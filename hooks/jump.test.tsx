import type { On } from 'claude-code'
import { expect, test, type Engine } from 'claude-code/testing'

import type { Peer } from '../types'
import { DEFAULTS } from './config'
import { snapshot } from './figures'
import { commandFor, devicePath, ITERM, paneOn, pickPeer, splitCommand, wayFrom } from './jump'
import { layout } from './layout'
import { peersText } from './peers'

const NOW = Date.parse('2026-12-30T10:00:00Z')
const HOUR = 3_600_000

test('the way to another session: your command, tmux inside tmux, iTerm2 inside iTerm2, else none', async () => {
  expect(wayFrom('', { termProgram: 'iTerm.app' })).toBe('iterm')
  expect(wayFrom('', { tmux: '/tmp/tmux-501/default,4242,0', termProgram: 'tmux' })).toBe('tmux')
  // tmux in an iTerm2 tab: the pane is what to select.
  expect(wayFrom('', { tmux: '/tmp/tmux-501/default,4242,0', termProgram: 'iTerm.app' })).toBe('tmux')
  expect(wayFrom('my-switch {tty}', { tmux: 'x', termProgram: 'iTerm.app' })).toBe('command')
  for (const other of ['Apple_Terminal', 'vscode', 'WezTerm', 'ghostty', undefined]) expect(wayFrom('  ', { termProgram: other })).toBeUndefined()
})

test('a command is cut into arguments, and only a device, a number and an id are filled in', async () => {
  expect(splitCommand('  my-switch   --to {tty} ')).toEqual(['my-switch', '--to', '{tty}'])
  expect(splitCommand(`sh -c 'go "$1"' _ "a b" ''`)).toEqual(['sh', '-c', 'go "$1"', '_', 'a b', ''])
  expect(splitCommand('')).toEqual([])
  const to = { tty: '/dev/ttys003', pid: 4242, id: 'a1b2-c3' }
  expect(commandFor(`sh -c 'go "$1" "$2"' _ {tty} pid:{pid}`, to)).toEqual(['sh', '-c', 'go "$1" "$2"', '_', '/dev/ttys003', 'pid:4242'])
  expect(commandFor('go --id={id} {tty}{tty}', to)).toEqual(['go', '--id=a1b2-c3', '/dev/ttys003/dev/ttys003'])
  // Nothing else, and nothing that could end an argument or start a command.
  expect(commandFor('go {name} {folder} {id}', { pid: 1, id: 'x"; rm -rf ~ #$(id)' })).toEqual(['go', '{name}', '{folder}', 'xrm-rfid'])
  expect(commandFor('go {tty}', { pid: 1, id: 'x' })).toEqual(['go', ''])
})

test('a terminal device, as ps prints it and as tmux lists its panes', async () => {
  expect(devicePath('ttys003 \n')).toBe('/dev/ttys003')
  expect(devicePath('pts/4\n')).toBe('/dev/pts/4')
  for (const none of ['??\n', '?', '-', '', '../etc', '/dev/ttys003', 'tty s']) expect(devicePath(none)).toBeUndefined()
  const listed = '/dev/ttys001 %0\n/dev/ttys003 %12\n/dev/ttys0031 %13\nnot a pane\n'
  expect(paneOn(listed, '/dev/ttys003')).toBe('%12')
  expect(paneOn(listed, '/dev/ttys009')).toBeUndefined()
  expect(paneOn('/dev/ttys003 main:1\n', '/dev/ttys003')).toBeUndefined()
})

const peer = (name: string, doing: Peer['doing'], more: Partial<Peer> = {}): Peer => ({ id: name, name, folder: `/code/${name}`, pid: 7, startedAt: NOW - HOUR, doing, ...more })

test('a session is named by its number in the list, or by a part of its name', async () => {
  const peers = [peer('Fix login', 'waiting'), peer('Fix logout', 'busy'), peer('docs', 'idle')]
  expect([pickPeer(peers, '1'), pickPeer(peers, ' 3 '), pickPeer(peers, 'DOC')].map(p => p?.name)).toEqual(['Fix login', 'docs', 'docs'])
  // No such number, a part two share, nothing.
  expect([pickPeer(peers, '0'), pickPeer(peers, '4'), pickPeer(peers, 'fix'), pickPeer(peers, 'zzz'), pickPeer(peers, '')]).toEqual([undefined, undefined, undefined, undefined, undefined])
  // The whole name tells one from another that holds it.
  expect(pickPeer([peer('api', 'busy'), peer('api v2', 'busy')], 'API')?.name).toBe('api')
})

test('each part of the line leads to the first of its sessions that has a terminal, shortened or not', async () => {
  const s = snapshot({ context: { window: 400_000 }, rateLimits: [] }, NOW, NOW)
  const peers = [peer('background', 'waiting', { pid: undefined, shortId: 'bf18ee75' }), peer('api', 'waiting'), peer('web', 'busy'), peer('old', 'idle', { pid: undefined })]
  const act = { turns: 0, tools: 0, agents: 0, input: { fresh: 0, cacheRead: 0, cacheWrite: 0 }, peers }
  const line = (columns: number) => layout(s, { ...DEFAULTS, showSession: false }, null, act, null, columns).peers.map(p => [p.segs.at(-1)?.text, p.to])
  expect(line(200)).toEqual([['2 waiting for you: background, api', 'api'], ['1 working', 'web'], ['1 idle', undefined]])
  expect(line(40)).toEqual([['2 waiting for you', 'api']])
})

test('the list numbers the sessions where this one can switch to them', async () => {
  const peers = [peer('api', 'waiting', { waitingFor: 'permission prompt' }), peer('web', 'busy')]
  expect(peersText(peers, NOW, 'en', true).split('\n')).toEqual([
    '**Other Claude sessions**',
    '```',
    '1  waiting for you (a permission)  api  api  open for 1h',
    '2  working                         web  web  open for 1h',
    '```',
    '',
    "`/gauge-sessions 1` switches to the first one's terminal; in the fullscreen view, so does a click on its part of the line under the prompt.",
  ])
  expect(peersText(peers, NOW, 'en')).not.toContain('gauge-sessions 1')
  expect(peersText(peers, NOW, 'zh', true)).toContain('`/gauge-sessions 1` 切到第一个会话所在的终端')
})

type Ran = { exitCode: number; stdout: string; stderr?: string }
const listed = (sessionId: string, more: object = {}) => ({ pid: 1, cwd: `/code/${sessionId}`, kind: 'interactive', startedAt: NOW - HOUR, sessionId, name: sessionId, status: 'idle', ...more })
const SESSIONS = [
  listed('own', { pid: 10, status: 'busy' }),
  listed('api', { pid: 4242, status: 'waiting', waitingFor: 'permission prompt' }),
  listed('web', { pid: 4343, status: 'busy' }),
  { id: 'bf18ee75', sessionId: 'night', cwd: '/code/night', kind: 'background', startedAt: NOW - HOUR, name: 'night', state: 'working' },
]

/** A session in a terminal that sets `env`, among others; `answers` is what each program prints, by its name. */
function inTerminal(on: On, env: Record<string, string>, answers: Record<string, (argv: readonly string[]) => Ran | undefined> = {}) {
  const toasts: string[] = []
  const ran: string[][] = []
  on('clock.now', () => ({ value: NOW }))
  on('clock.after', () => ({ value: undefined }))
  on('clock.every', () => ({ value: undefined }) as never)
  on('command.register', () => ({ value: undefined }) as never)
  on('ui.status', () => ({ value: undefined }) as never)
  on('ui.toast', (_, e) => {
    toasts.push(e.text)
    return { value: undefined }
  })
  on('env.get', (_, e) => ({ value: env[e.name] }) as never)
  on('settings.read', () => ({ value: {} }))
  on('store.get', () => ({ value: undefined, version: 0 }) as never)
  on('store.set', () => ({ value: { isSet: false, version: 0 } }))
  on('store.keys', () => ({ value: [] }))
  on('agent.list', () => ({ value: [] }))
  on('session.id', () => ({ value: 'own' }))
  on('session.surfaces', () => ({ value: ['terminal'] }) as never)
  on('session.model', () => ({ value: 'claude-opus-5-6' }) as never)
  on('session.usage', () => ({ value: { context: { window: 400_000 }, rateLimits: [], startedAt: NOW } }) as never)
  on('process.run', (_, e) => {
    const name = e.argv[0] ?? ''
    if (name !== 'claude') ran.push([...e.argv])
    const all: typeof answers = {
      claude: () => ({ exitCode: 0, stdout: JSON.stringify(SESSIONS) }),
      ps: argv => ({ exitCode: 0, stdout: argv.at(-1) === '4242' ? 'ttys003 \n' : 'ttys004 \n' }),
      ...answers,
    }
    const out = all[name]?.(e.argv)
    if (!out) throw new Error(`no such program: ${name}`)
    return { value: { stderr: '', isStdoutTruncated: false, isStderrTruncated: false, ...out } }
  })
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  return { toasts, ran }
}

const mount = ($: Engine, isFullscreen = true) =>
  $.ui.mount({
    plugin: 'cc-cockpit',
    surface: 'terminal',
    component: 'PromptHint',
    props: { isDraft: false, isWorking: false, hint: '' },
    viewport: { columns: 160, rows: 40, isFullscreen },
  } as never)

/** The session started, and its line of the others drawn, in the fullscreen terminal or not. */
async function started($: Engine, isFullscreen = true) {
  await $.session.start({ source: 'startup', cwd: '/work' } as never)
  for (let i = 0; i < 50; i++) {
    const ui = await mount($, isFullscreen)
    if (JSON.stringify(await ui.find({ type: 'Box' })).includes('waiting for you')) return ui
    await ui.unmount()
  }
  throw new Error('the other sessions were not drawn')
}

const run = ($: Engine, args: string) => $.command.run({ command: 'gauge-sessions', args, origin: { kind: 'composer' }, presentation: { isFullscreen: true, columns: 160 } } as never)

test("in iTerm2 a click on a session's part of the line selects its tab", async ($, on) => {
  let found = 'found\n'
  const { toasts, ran } = inTerminal(on, { TERM_PROGRAM: 'iTerm.app' }, { osascript: () => ({ exitCode: 0, stdout: found }) })
  const ui = await started($)
  const drawn = JSON.stringify(await ui.find({ type: 'Box' }))
  // The line reads as before; each part with a session to go to is a button.
  expect(drawn).toContain('1 waiting for you: api (a permission)')
  expect(drawn).toContain('"key":"go:api"')
  expect(drawn).toContain('"key":"go:web"')
  await ui.press({ key: 'go:api' })
  expect(ran).toEqual([
    ['ps', '-o', 'tty=', '-p', '4242'],
    ['osascript', '-e', ITERM, '/dev/ttys003'],
  ])
  expect(toasts).toEqual([])
  // A tab iTerm2 does not have: in another program's window, or closed since.
  found = '\n'
  await ui.press({ key: 'go:web' })
  expect(ran.at(-1)).toEqual(['osascript', '-e', ITERM, '/dev/ttys004'])
  expect(toasts).toEqual(['Could not find the terminal of "web" from here: it may be in another terminal program.'])
  await ui.unmount()
})

test('no button where a press is not heard, or the terminal has no way', async ($, on) => {
  inTerminal(on, { TERM_PROGRAM: 'iTerm.app' })
  const scrolling = await started($, false)
  expect(await scrolling.find({ type: 'Button' })).toBeUndefined()
  expect(JSON.stringify(await scrolling.find({ type: 'Box' }))).toContain('1 waiting for you: api (a permission)')
  await scrolling.unmount()
})

test('a terminal with no way known: the line as it was, and the command says what to set', async ($, on) => {
  const { ran } = inTerminal(on, { TERM_PROGRAM: 'Apple_Terminal' })
  const ui = await started($)
  expect(await ui.find({ type: 'Button' })).toBeUndefined()
  await ui.unmount()
  const list = await run($, '')
  expect(list.text).toContain('waiting for you (a permission)  api')
  expect(list.text).not.toContain('gauge-sessions 1')
  expect((await run($, '1')).text).toBe('No way is known here to switch to another session from this terminal. In `/config`, set `jumpCommand` to a command that does.')
  expect(ran).toEqual([])
})

test('in tmux the pane is selected, in its window, and the client switched to it', async ($, on) => {
  const { ran } = inTerminal(on, { TMUX: '/tmp/tmux-501/default,4242,0', TERM_PROGRAM: 'tmux' }, {
    tmux: argv => ({ exitCode: 0, stdout: argv[1] === 'list-panes' ? '/dev/ttys001 %0\n/dev/ttys003 %7\n' : '' }),
  })
  const ui = await started($)
  await ui.unmount()
  expect((await run($, 'api')).text).toBe('Switched to "api".')
  expect(ran).toEqual([
    ['ps', '-o', 'tty=', '-p', '4242'],
    ['tmux', 'list-panes', '-a', '-F', '#{pane_tty} #{pane_id}'],
    ['tmux', 'select-window', '-t', '%7'],
    ['tmux', 'select-pane', '-t', '%7'],
    ['tmux', 'switch-client', '-t', '%7'],
  ])
  // A session outside tmux, in a tab of its own.
  expect((await run($, 'web')).text).toBe('Could not find the terminal of "web" from here: it may be in another terminal program.')
})

test('/gauge-sessions with a number or a name switches, and says what came of it', async ($, on) => {
  const { ran } = inTerminal(on, { TERM_PROGRAM: 'iTerm.app' }, {
    ps: argv => (argv.at(-1) === '4343' ? { exitCode: 0, stdout: '??\n' } : { exitCode: 0, stdout: 'ttys003\n' }),
    osascript: () => ({ exitCode: 1, stdout: '', stderr: 'execution error: Not authorized to send Apple events to iTerm2. (-1743)\n' }),
  })
  const ui = await started($)
  await ui.unmount()
  const list = (await run($, '')).text
  expect(list).toContain('1  waiting for you (a permission)  api')
  expect(list).toContain('`/gauge-sessions 1` switches to')
  expect((await run($, '1')).text).toBe('Could not switch to "api": execution error: Not authorized to send Apple events to iTerm2. (-1743)')
  // Its process is on no terminal; one in the background has none of its own.
  expect((await run($, 'web')).text).toBe('"web" has no terminal to switch to.')
  expect((await run($, 'night')).text).toBe('"night" runs in the background: `claude attach bf18ee75` opens it.')
  expect((await run($, '9')).text).toBe('No session "9". `/gauge-sessions` lists them.')
  expect(ran.filter(a => a[0] === 'osascript')).toHaveLength(1)
})

test('your own command takes the place of the ways known here, in any terminal', { options: { jumpCommand: `sh -c 'my-switch "$1"' _ {pid}` } }, async ($, on) => {
  let exitCode = 0
  const { ran, toasts } = inTerminal(on, { TERM_PROGRAM: 'WezTerm' }, { sh: () => ({ exitCode, stdout: '', stderr: 'my-switch: no such pane\nand more\n' }) })
  const ui = await started($)
  await ui.press({ key: 'go:api' })
  // The device is not asked for when the command does not name it.
  expect(ran).toEqual([['sh', '-c', 'my-switch "$1"', '_', '4242']])
  expect(toasts).toEqual([])
  exitCode = 3
  await ui.press({ key: 'go:web' })
  expect(ran.at(-1)).toEqual(['sh', '-c', 'my-switch "$1"', '_', '4343'])
  expect(toasts).toEqual(['Could not switch to "web": my-switch: no such pane'])
  await ui.unmount()
})

test('a command that names the device gets it, and is not run for a session on none', { options: { jumpCommand: 'my-switch {tty} {id}' } }, async ($, on) => {
  const { ran } = inTerminal(on, {}, {
    ps: argv => ({ exitCode: 0, stdout: argv.at(-1) === '4242' ? 'pts/4\n' : '?\n' }),
    'my-switch': () => ({ exitCode: 0, stdout: '' }),
  })
  const ui = await started($)
  await ui.unmount()
  expect((await run($, '1')).text).toBe('Switched to "api".')
  expect((await run($, '2')).text).toBe('"web" has no terminal to switch to.')
  expect(ran).toEqual([['ps', '-o', 'tty=', '-p', '4242'], ['my-switch', '/dev/pts/4', 'api'], ['ps', '-o', 'tty=', '-p', '4343']])
})
