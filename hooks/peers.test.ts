import type { On } from 'claude-code'
import { expect, test, type Engine } from 'claude-code/testing'

import type { Peer } from '../types'
import { DEFAULTS, type Config } from './config'
import { snapshot } from './figures'
import { layout, layoutText } from './layout'
import { isLeftBehind, peersText, readPeers } from './peers'
import { cells, cut } from './text'

const NOW = Date.parse('2026-12-30T10:00:00Z')
const HOUR = 3_600_000

/** A session as `claude agents --json` prints it. */
const listed = (sessionId: string, more: object = {}) => ({
  pid: 1, cwd: `/code/${sessionId}`, kind: 'interactive', startedAt: NOW - HOUR, sessionId, name: `${sessionId} work`, status: 'idle', ...more,
})
const waits = { status: 'waiting', waitingFor: 'permission prompt' }

test('the other sessions, as Claude Code lists them', async () => {
  const text = JSON.stringify([
    listed('own', { status: 'busy' }),
    listed('done'),
    listed('works', { status: 'busy' }),
    listed('old', { ...waits, startedAt: NOW - 9 * HOUR }),
    listed('new', { status: 'waiting', waitingFor: 'input needed', name: undefined }),
    // In the background, `state` says it: with no process, or between two steps of its work.
    { id: 'b1', sessionId: 'asks', cwd: '/home/me', kind: 'background', startedAt: NOW - 2 * HOUR, name: 'two\nlines \u001b[31m', state: 'blocked' },
    { id: 'b2', sessionId: 'loop', cwd: '/code/loop', kind: 'background', startedAt: NOW, name: 'loop', state: 'working', status: 'idle' },
    { id: 'b3', cwd: '/code/x', kind: 'background', startedAt: NOW, state: 'done' },
    // Not known what these are doing.
    listed('failed', { state: 'failed' }),
    listed('odd', { status: 'dreaming' }),
    { cwd: '/code/none', kind: 'interactive', status: 'busy' },
  ])
  const peers = readPeers(text, 'own')
  expect(peers.map(p => [p.id, p.doing])).toEqual([
    ['new', 'waiting'], ['asks', 'waiting'], ['old', 'waiting'], ['loop', 'busy'], ['works', 'busy'], ['b3', 'idle'], ['done', 'idle'],
  ])
  expect(peers[0]).toEqual({ id: 'new', name: 'new', folder: '/code/new', pid: 1, startedAt: NOW - HOUR, doing: 'waiting', waitingFor: 'input needed' })
  // A background session between two steps has no process, so no terminal to go to.
  expect(peers[1]?.pid).toBeUndefined()
  expect(peers[1]).toMatchObject({ shortId: 'b1', name: 'two lines [31m', folder: '/home/me' })
  expect(readPeers('[]', 'own')).toEqual([])
  expect(() => readPeers('{}', 'own')).toThrow()
  expect(() => readPeers('no sessions', 'own')).toThrow()
})

const peer = (name: string, doing: Peer['doing'], waitingFor?: string): Peer => ({ id: name, name, folder: `/code/${name}`, startedAt: NOW - HOUR, doing, waitingFor })

test('their line: who waits, how many work or are idle, and only that', async () => {
  const s = snapshot({ context: { window: 400_000 }, rateLimits: [] }, NOW, NOW)
  const line = (peers: Peer[] | undefined, c: Partial<Config> = {}, columns = 200) => {
    const act = { turns: 0, tools: 0, agents: 0, input: { fresh: 0, cacheRead: 0, cacheWrite: 0 }, peers }
    return layoutText(layout(s, { ...DEFAULTS, showSession: false, ...c }, null, act, null, columns))[0]
  }
  const all = [peer('api', 'waiting', 'permission prompt'), peer('web', 'busy'), peer('docs', 'busy'), peer('blog', 'idle')]
  expect(line(all)).toBe('Other sessions 1 waiting for you: api (a permission) · 2 working · 1 idle')
  expect(line(all, { lang: 'zh' })).toBe('其他会话 1 个在等你: api（确认权限） · 2 个在干活 · 1 个空闲')
  expect(line([peer('blog', 'idle')])).toBe('Other sessions 1 idle')
  expect(line([peer('api', 'waiting', 'something new')])).toBe('Other sessions 1 waiting for you: api')
  const three = [peer('api', 'waiting', 'input needed'), peer('a name that goes on and on and on', 'waiting'), peer('c', 'waiting')]
  expect(line(three)).toBe('Other sessions 3 waiting for you: api, a name that goes on and…, …')
  // Narrow, who waits goes after the rest, that someone does stays.
  expect(line(all, {}, 60)).toBe('Other sessions 1 waiting for you: api (a permission)')
  expect(line(all, {}, 50)).toBe('Other sessions 1 waiting for you')
  for (const none of [undefined, []]) expect(line(none)).toBeUndefined()
  expect(line(all, { showOtherSessions: false })).toBeUndefined()
})

test('a name is cut by the cells it takes', async () => {
  expect(cut('仓库文档状态', 12)).toBe('仓库文档状态')
  expect(cut('仓库文档状态', 11)).toBe('仓库文档状…')
  expect(cut('仓库文档状态', 10)).toBe('仓库文档…')
  expect(cells('🚀 go')).toBe(5)
})

test('/gauge-sessions: each one, and how to open one in the background', async () => {
  const hidden: Peer = { ...peer('fix login', 'waiting', 'input needed'), folder: '/home/a/app', shortId: 'bf18ee75', startedAt: NOW - 26 * HOUR }
  expect(peersText([hidden, { ...peer('写文档', 'busy'), folder: '/home/b/app' }], NOW, 'en').split('\n')).toEqual([
    '**Other Claude sessions**',
    '```',
    'waiting for you (a question)  fix login  a/app  open for 1d2h  background bf18ee75',
    'working                       写文档     b/app  open for 1h',
    '```',
    '',
    'A background session: `claude attach <id>` opens it, `claude rm <id>` takes it off the list and keeps its conversation.',
  ])
  expect(peersText([peer('web', 'idle')], NOW, 'zh')).toBe('**其他 Claude 会话**\n```\n空闲  web  web  已开 1小时\n```')
  expect(peersText([], NOW, 'zh')).toBe('本机没有其他会话。')
  // An age is rounded down: open a minute past three hours is not open for four.
  expect(peersText([{ ...peer('web', 'idle'), startedAt: NOW - 3 * HOUR - 60_000 }], NOW, 'en')).toContain('open for 3h\n')
  expect(peersText([{ ...peer('web', 'idle'), startedAt: NOW - 61_000 }], NOW, 'en')).toContain('open for 1m\n')
})

type Ran = { exitCode: number; stdout: string }

/** A session among others: `list` is what the command prints at each call. */
function among(on: On, list: () => Ran | undefined, surfaces: readonly string[] = ['terminal']) {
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
  on('env.get', () => ({ value: undefined }) as never)
  on('settings.read', () => ({ value: {} }))
  on('store.get', () => ({ value: undefined, version: 0 }) as never)
  on('store.set', () => ({ value: { isSet: false, version: 0 } }))
  on('store.keys', () => ({ value: [] }))
  on('agent.list', () => ({ value: [] }))
  on('session.id', () => ({ value: 'own' }))
  on('session.surfaces', () => ({ value: surfaces }) as never)
  on('session.model', () => ({ value: 'claude-opus-5-6' }) as never)
  on('session.usage', () => ({ value: { context: { window: 400_000 }, rateLimits: [], startedAt: NOW } }) as never)
  on('process.run', (_, e) => {
    if (!e.argv.includes('agents')) throw new Error('not here')
    ran.push([...e.argv])
    const out = list()
    if (!out) throw new Error('no such program')
    return { value: { ...out, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('turn.complete', () => ({ text: '' }))
  return { toasts, ran }
}

const start = ($: Engine) => $.session.start({ source: 'startup', cwd: '/work' } as never)
const endTurn = ($: Engine) => $.turn.complete({ answer: 'a', durationMs: 1000, isAborted: false, turnId: 't', reason: 'answer' })
const ok = (...all: object[]): Ran => ({ exitCode: 0, stdout: JSON.stringify([listed('own', { status: 'busy' }), ...all]) })

async function drawn($: Engine): Promise<string> {
  const ui = await $.ui.mount({ plugin: 'cc-cockpit', surface: 'terminal', component: 'PromptHint', props: { isDraft: false, isWorking: false, hint: '' } } as never)
  const text = JSON.stringify(await ui.find({ type: 'Box' }))
  await ui.unmount()
  return text
}

/** Waits for work a hook started and did not wait for. */
async function until(isDone: () => boolean | Promise<boolean>): Promise<void> {
  for (let i = 0; i < 50 && !(await isDone()); i++);
}

test('a session that starts to wait is told of once, each time it does', async ($, on) => {
  let list = ok(listed('a', waits), listed('b', { status: 'busy' }))
  const { toasts, ran } = among(on, () => list)
  const turn = async (next: Ran, isShown: string) => {
    list = next
    await endTurn($)
    await until(async () => (await drawn($)).includes(isShown))
  }
  await start($)
  await until(async () => (await drawn($)).includes('a work'))
  expect(await drawn($)).toContain('1 waiting for you: a work (a permission)')
  expect(ran[0]).toEqual(['claude', 'agents', '--json'])
  // It was waiting before this session looked.
  expect(toasts).toEqual([])
  await turn(ok(listed('a', waits), listed('b', { status: 'waiting', waitingFor: 'input needed' })), '2 waiting')
  expect(toasts).toEqual(['Session "b work" is waiting for you (a question)'])
  await turn(ok(listed('a', waits), listed('b', { status: 'waiting' }), listed('c')), '1 idle')
  expect(toasts).toHaveLength(1)
  await turn(ok(listed('b', { status: 'busy' })), '1 working')
  await turn(ok(listed('b', { status: 'waiting' })), '1 waiting')
  expect(toasts.slice(1)).toEqual(['Session "b work" is waiting for you'])
})

test('sessions that cannot be listed leave no line, and no warning when they can again', async ($, on) => {
  let list: Ran | undefined = ok(listed('a', waits))
  const { toasts } = among(on, () => list)
  await start($)
  await until(async () => (await drawn($)).includes('Other sessions'))
  for (const bad of [{ exitCode: 1, stdout: '[]' }, { exitCode: 0, stdout: 'Usage: claude' }, undefined]) {
    list = bad
    await endTurn($)
    await until(async () => !(await drawn($)).includes('Other sessions'))
    expect(await drawn($)).not.toContain('Other sessions')
    const ran = await $.command.run({ command: 'gauge-sessions', args: '' } as never)
    expect(ran.text).toContain('Could not list the sessions')
    list = ok(listed('a', waits))
    await endTurn($)
    await until(async () => (await drawn($)).includes('Other sessions'))
  }
  expect(await drawn($)).toContain('1 waiting for you')
  expect(toasts).toEqual([])
})

test('a session left behind: no process, not at work, started over a week ago', async () => {
  const DAY = 24 * HOUR
  const old: Peer = { ...peer('hud', 'waiting'), startedAt: NOW - 90 * DAY }
  expect(isLeftBehind(old, NOW)).toBe(true)
  expect(isLeftBehind({ ...old, doing: 'idle' }, NOW)).toBe(true)
  // Between two steps of its work, or opened again.
  expect(isLeftBehind({ ...old, doing: 'busy' }, NOW)).toBe(false)
  expect(isLeftBehind({ ...old, pid: 1 }, NOW)).toBe(false)
  expect(isLeftBehind({ ...old, startedAt: NOW - 7 * DAY }, NOW)).toBe(false)
  expect(isLeftBehind({ ...old, startedAt: 0 }, NOW)).toBe(false)
})

test('one left behind is not under the prompt, but /gauge-sessions lists it', async ($, on) => {
  const left = { id: 'bf18ee75', sessionId: 'hud', cwd: '/home/me', kind: 'background', startedAt: NOW - 90 * 24 * HOUR, name: 'hud work', state: 'blocked' }
  let list = ok(left, listed('a', waits))
  const { toasts } = among(on, () => list)
  await start($)
  await until(async () => (await drawn($)).includes('a work'))
  expect(await drawn($)).toContain('1 waiting for you: a work (a permission)')
  list = ok(left)
  await endTurn($)
  await until(async () => !(await drawn($)).includes('Other sessions'))
  expect(await drawn($)).not.toContain('Other sessions')
  const ran = await $.command.run({ command: 'gauge-sessions', args: '' } as never)
  expect(ran.text).toContain('hud work')
  expect(ran.text).toContain('claude rm')
  expect(toasts).toEqual([])
})

test('no command is run where nothing draws', async ($, on) => {
  const { ran } = among(on, () => ok(listed('a')), [])
  await start($)
  await endTurn($)
  await until(() => ran.length > 0)
  expect(ran).toEqual([])
})
