import type { On } from 'claude-code'
import { expect, test, type Engine } from 'claude-code/testing'

import { credentialsDir, parseAccount, tokenFrom, usesOwnBilling, mayAsk, readShared, waitAfter } from './account'
import type { Account } from '../types'
import { DEFAULTS } from './config'
import { allLimits, crossings, snapshot } from './figures'

const NOW = Date.parse('2026-12-30T10:00:00Z')

// The shape the usage endpoint answered with, trimmed to what the gauge reads.
const BODY = JSON.stringify({
  five_hour: { utilization: 4 },
  limits: [
    { kind: 'session', group: 'session', percent: 4, percent_precise: 4.0, resets_at: '2026-12-30T12:20:00+00:00', scope: null },
    { kind: 'weekly_all', group: 'weekly', percent: 72, percent_precise: 72.0, resets_at: '2026-12-31T04:00:00+00:00', scope: null },
    {
      kind: 'weekly_scoped',
      group: 'weekly',
      percent: 90,
      percent_precise: 89.5,
      severity: 'critical',
      resets_at: '2026-12-31T04:00:00+00:00',
      scope: { model: { id: null, display_name: 'Fable' }, surface: null },
      scope_key: 'fable',
    },
  ],
})

test('reads the Fable weekly row and the windows', async () => {
  expect(parseAccount(BODY, NOW)).toEqual({
    at: NOW,
    models: [{ kind: 'model:fable', label: 'Fable', percent: 89.5, resetsAt: '2026-12-31T04:00:00+00:00' }],
    windows: [
      { kind: 'five_hour', percent: 4, resetsAt: '2026-12-30T12:20:00+00:00' },
      { kind: 'seven_day', percent: 72, resetsAt: '2026-12-31T04:00:00+00:00' },
    ],
  })
})

test('a subscription without model limits shows no model row', async () => {
  const a = parseAccount(JSON.stringify({ limits: [{ kind: 'session', percent: 10 }] }), NOW)
  expect(a?.models).toEqual([])
})

test('unknown answers yield nothing', async () => {
  expect(parseAccount('not json', NOW)).toBeNull()
  expect(parseAccount('{}', NOW)).toBeNull()
})

test('token from the stored credentials', async () => {
  expect(tokenFrom('{"claudeAiOauth":{"accessToken":"abc"}}')).toBe('abc')
  expect(tokenFrom('{}')).toBeUndefined()
  expect(tokenFrom('nope')).toBeUndefined()
})

test('Fable joins the gauges after the engine windows, and warns', async () => {
  const a = parseAccount(BODY, NOW)
  const s = snapshot(
    {
      context: { window: 400_000, percent: 10 },
      rateLimits: [{ kind: 'five_hour', percentUsed: 5, resetsAt: '2026-12-30T12:20:00Z' }],
    },
    NOW,
    NOW,
  )
  expect(allLimits(s, a).map(l => `${l.label ?? l.kind} ${l.percent}`)).toEqual(['five_hour 5', 'Fable 89.5'])
  expect(crossings(s, DEFAULTS, a).map(c => c.text)).toEqual(['Claude Fable weekly limit at 89.5%, resets in 18h'])
})

test('before the engine reports, the account windows stand in', async () => {
  const a = parseAccount(BODY, NOW)
  const s = snapshot({ context: { window: 400_000 }, rateLimits: [] }, NOW, NOW)
  expect(allLimits(s, a).map(l => l.label ?? l.kind)).toEqual(['five_hour', 'seven_day', 'Fable'])
})

test('a session billed elsewhere does not show the stored login\'s limits', async () => {
  const none = { clouds: [undefined], keys: [undefined] }
  expect(usesOwnBilling(none, false)).toBe(false)
  expect(usesOwnBilling({ ...none, clouds: [undefined, '1'] }, true)).toBe(true)
  expect(usesOwnBilling({ ...none, clouds: ['0', 'false'] }, false)).toBe(false)
  expect(usesOwnBilling({ ...none, keys: [undefined, 'k'] }, false)).toBe(true)
  // A key set but not used: the session reports subscription limits.
  expect(usesOwnBilling({ ...none, keys: ['k'] }, true)).toBe(false)
})

test('the credentials folder: the custom one, else the home\'s', async () => {
  expect(credentialsDir('/work/claude', '/home/me')).toBe('/work/claude')
  expect(credentialsDir(undefined, 'C:\\Users\\me')).toBe('C:\\Users\\me/.claude')
  expect(credentialsDir(undefined, undefined)).toBeUndefined()
})

test('what sessions share: read with care, asked for in turn', async () => {
  const at = NOW - 60_000
  const fable = { kind: 'model:fable', label: 'Fable', percent: 89.5, resetsAt: '2026-12-31T04:00:00Z' }
  const gone = { kind: 'seven_day', percent: 75, resetsAt: '2026-12-30T01:00:00Z' }
  const stored = { triedAt: at, account: { at, models: [fable, { kind: 1 }], windows: [gone] } }
  // A window that has reset since is left out, and an answer of over an hour.
  expect(readShared(stored, NOW).account).toEqual({ at, models: [fable], windows: [] })
  expect(readShared(stored, NOW + 2 * 3_600_000).account).toBeUndefined()
  expect([undefined, null, 3, 'x'].map(v => readShared(v, NOW))).toEqual(Array(4).fill({ triedAt: 0 }))

  expect(mayAsk({ triedAt: at }, 60_000, NOW)).toBe(true)
  expect(mayAsk({ triedAt: at }, 300_000, NOW)).toBe(false)
  expect(mayAsk({ triedAt: 0, waitUntil: NOW + 1 }, 60_000, NOW)).toBe(false)
  // A clock set back does not stop it for good.
  expect(mayAsk({ triedAt: NOW + 9e9, waitUntil: NOW + 9e9 }, 60_000, NOW)).toBe(true)

  // Refused: the wait alone counts, however long ago the last try was allowed to be.
  expect(mayAsk({ triedAt: NOW - 30_000, refused: 1, waitUntil: NOW }, 300_000, NOW)).toBe(true)

  const seconds = (refused: number, said?: string) =>
    (waitAfter(said === undefined ? {} : { 'retry-after': said }, refused, NOW) - NOW) / 1000
  expect([1, 2, 3, 4, 5, 6, 99].map(n => seconds(n))).toEqual([30, 60, 120, 240, 300, 300, 300])
  expect(seconds(1, '900')).toBe(900)
  expect(seconds(4, '10')).toBe(240)
  expect(seconds(1, '999999')).toBe(3600)
})

/** A session before its first response, whose limits request answers `answer`. */
function opening(on: On, kept: Map<string, unknown>, answer: () => { status: number; text: string }, isReady?: Promise<void>) {
  let asked = 0
  let version = 1
  on('clock.now', () => ({ value: NOW }))
  on('clock.after', () => ({ value: undefined }))
  on('session.measure', (_, e) => ({ changed: e.changed }))
  on('session.machine', () => ({ value: { sysname: 'Linux' } }) as never)
  on('env.get', (_, e) => ({ value: e.name === 'HOME' ? '/home/me' : undefined }) as never)
  on('fs.read', () => ({ value: '{"claudeAiOauth":{"accessToken":"abc"}}' }) as never)
  on('settings.read', () => ({ value: {} }))
  on('store.get', (_, e) => ({ value: kept.get(e.key), version }))
  on('store.set', (_, e) => {
    if (e.ifVersion !== undefined && e.ifVersion !== version) return { value: { isSet: false, version } }
    kept.set(e.key, JSON.parse(JSON.stringify(e.value)))
    return { value: { isSet: true, version: ++version } }
  })
  on('http.fetch', async () => {
    asked++
    await isReady
    const { status, text } = answer()
    return { value: { status, ok: status === 200, headers: {}, text } }
  })
  const breakdown = { totalTokens: 37_000, rawMaxTokens: 400_000, autoCompactThreshold: 367_000, isAutoCompactEnabled: true, modelLabel: 'Opus 5.6', categories: [] }
  on('session.usage', () => ({ value: { context: { window: 400_000, breakdown }, rateLimits: [], cost: { usd: 0 }, startedAt: NOW } }) as never)
  return () => asked
}

const measure = { context: { window: 400_000 }, rateLimits: [{ kind: 'five_hour' as const, percentUsed: 1, resetsAt: '2026-12-30T12:20:00Z' }], cost: { usd: 0 }, changed: ['rateLimits' as const] }

async function screen($: Engine): Promise<string> {
  const ui = await $.ui.mount({ plugin: 'cc-cockpit', surface: 'terminal', component: 'PromptHint', props: { isDraft: false, isWorking: false, hint: '' } } as never)
  const drawn = JSON.stringify(await ui.find({ type: 'Box' }))
  await ui.unmount()
  return drawn
}

test('refused by the endpoint, a session shows what another one was told, and says to wait', async ($, on) => {
  const account = { at: NOW - 600_000, models: [{ kind: 'model:fable', label: 'Fable', percent: 89.5, resetsAt: '2026-12-31T04:00:00Z' }], windows: [] }
  const kept = new Map<string, unknown>([['account', { triedAt: NOW - 600_000, account }]])
  const asked = opening(on, kept, () => ({ status: 429, text: '' }))
  await $.session.measure(measure)
  let drawn = ''
  await until(async () => {
    drawn = await screen($)
    return (kept.get('account') as { waitUntil?: number }).waitUntil !== undefined
  })
  expect(asked()).toBe(1)
  expect(kept.get('account')).toEqual({ triedAt: NOW, refused: 1, waitUntil: NOW + 30_000, account })
  expect(drawn).toContain('Fable')
})

for (const [name, status, after] of [
  ['refused again, it waits longer', 429, { triedAt: NOW, refused: 3, waitUntil: NOW + 120_000 }],
  ['answered, it starts over', 200, { triedAt: NOW, refused: 0 }],
] as const) {
  test(`after two refusals: ${name}`, async ($, on) => {
    const kept = new Map<string, unknown>([['account', { triedAt: NOW - 60_000, refused: 2, waitUntil: NOW }]])
    const asked = opening(on, kept, () => ({ status, text: BODY }))
    await $.session.measure(measure)
    await until(async () => {
      await screen($)
      return (kept.get('account') as { refused?: number }).refused !== 2
    })
    expect(asked()).toBe(1)
    const { account, ...rest } = kept.get('account') as { account?: Account }
    expect(rest).toEqual(after)
    expect(account !== undefined).toBe(status === 200)
  })
}

test('an answer another session just got is used without asking', async ($, on) => {
  const account = { at: NOW - 10_000, models: [{ kind: 'model:fable', label: 'Fable', percent: 89.5, resetsAt: '2026-12-31T04:00:00Z' }], windows: [] }
  const asked = opening(on, new Map([['account', { triedAt: NOW - 10_000, account }]]), () => ({ status: 200, text: BODY }))
  await $.session.measure(measure)
  let drawn = ''
  await until(async () => (drawn = await screen($)).includes('Fable'))
  expect(drawn).toContain('Fable')
  expect(asked()).toBe(0)
})

test('the first screen: the context as estimated, and the session just started', async ($, on) => {
  opening(on, new Map(), () => ({ status: 200, text: BODY }))
  await $.session.measure(measure)
  let drawn = ''
  await until(async () => (drawn = await screen($)).includes('~37k'))
  expect(drawn).toContain('~37k / 400k used')
  expect(drawn).toContain('just started')
  expect(drawn).not.toContain('$0.00')
})

test('a session starts without waiting for the limits, and does not warn of them', async ($, on) => {
  let answer = () => {}
  const isAnswered = new Promise<void>(done => (answer = done))
  const toasts: string[] = []
  opening(on, new Map(), () => ({ status: 200, text: BODY }), isAnswered)
  on('session.model', () => ({ value: 'claude-opus-5-6' }) as never)
  on('command.register', () => ({ value: undefined }) as never)
  on('clock.every', () => ({ value: undefined }) as never)
  on('ui.status', () => ({ value: undefined }) as never)
  on('ui.toast', (_, e) => {
    toasts.push(String(e.text))
    return { value: undefined } as never
  })
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  await $.session.start({ source: 'startup', cwd: '/work' } as never)
  // Not answered until the session has started: waiting for it would never end.
  answer()
  let drawn = ''
  await until(async () => (drawn = await screen($)).includes('Fable'))
  expect(drawn).toContain('Fable')
  expect(toasts).toEqual([])
})

test('/gauge waits for the limits asked for a moment ago', async ($, on) => {
  let answer = () => {}
  const isAnswered = new Promise<void>(done => (answer = done))
  const asked = opening(on, new Map(), () => ({ status: 200, text: BODY }), isAnswered)
  await $.session.measure(measure)
  await until(async () => asked() === 1)
  const report = $.command.run({ command: 'gauge', args: '' } as never) as Promise<{ text: string }>
  answer()
  expect((await report).text).toContain('Fable')
  expect(asked()).toBe(1)
})

/** Waits for work a hook started and did not wait for. */
async function until(isDone: () => Promise<boolean>): Promise<void> {
  for (let i = 0; i < 50 && !(await isDone()); i++);
}
