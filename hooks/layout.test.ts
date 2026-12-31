import { expect, test } from 'claude-code/testing'

import type { Activity, Peer, Repo, Turn } from '../types'
import { DEFAULTS, type Config } from './config'
import { snapshot, type Usage } from './figures'
import { barText, layout, layoutText, showsCost } from './layout'
import { cells } from './text'

const NOW = Date.parse('2026-12-30T10:00:00Z')
const H = 3_600_000
const idle: Activity = { turns: 0, tools: 0, agents: 0, input: { fresh: 0, cacheRead: 0, cacheWrite: 0 } }
const noReading: Usage = { context: { window: 400_000 }, rateLimits: [] }

test('the lines in their order: the repository, the context, the limits, the session, the other sessions', async () => {
  const repo: Repo = { name: 'my-app', branch: 'main', isWorktree: false, changed: 2, added: 30, removed: 4, conflicts: 0, unpushed: 1 }
  const peers: Peer[] = [{ id: 'api', name: 'api', folder: '/code/api', startedAt: NOW - H, doing: 'busy' }]
  const u: Usage = {
    context: { window: 400_000, tokens: 100_000, percent: 25 },
    // Three of its five hours gone: an even use would be at 60%.
    rateLimits: [{ kind: 'five_hour', percentUsed: 40, resetsAt: '2026-12-30T12:00:00Z' }],
  }
  const s = snapshot(u, NOW, NOW - 10 * 60_000)
  const act = { ...idle, turns: 3, repo, peers }
  expect(layoutText(layout(s, DEFAULTS, null, act, null))).toEqual([
    'Repo my-app · main · 2 files changed +30 -4 · 1 unpushed',
    'Context ██░░░░░░ 25% · 100k / 400k used',
    '5-hour ███▒▒░░░ 40%',
    'Session 10m · 3 turns',
    'Other sessions 1 working',
  ])
  // The limits view has no room for the repository or the other sessions either.
  expect(layoutText(layout(s, DEFAULTS, null, act, null, 200, 'limits'))).toEqual(['5-hour ███▒▒░░░ 40%'])
  expect(layoutText(layout(s, DEFAULTS, null, act, null, 200, 'off'))).toEqual([])
  // Nothing known but the figures: the context and the session alone.
  for (const none of [null, undefined]) {
    expect(layoutText(layout(snapshot({ ...u, rateLimits: [] }, NOW, NOW - 10 * 60_000), DEFAULTS, none, none, none))).toEqual([
      'Context ██░░░░░░ 25% · 100k / 400k used',
      'Session 10m',
    ])
  }
})

test('the context line: at the compaction point, compacted often, after a turn that shrank it', async () => {
  const s = snapshot({ context: { window: 400_000, tokens: 372_000, percent: 93 }, rateLimits: [] }, NOW, NOW)
  const c: Config = { ...DEFAULTS, showSession: false }
  const shrank: Turn = { durationMs: 5000, tools: 0, ctxDelta: -3200 }
  const past = layout(s, c, null, { ...idle, compactAt: 367_000, compactions: 3 }, shrank)
  expect(layoutText(past)).toEqual([
    'Context ███████░ 93% · 372k / 400k used · 0 to auto-compact · compacted 3× · last turn -3.2k',
    'last turn 5s',
  ])
  // Yellow: compaction is due, and three compactions are many.
  expect(past.contextInfo.map(p => p.segs[0]?.color)).toEqual([undefined, 'warning', 'warning', undefined])
  // Narrow, what is due stays after the tokens have gone.
  expect(layoutText(layout(s, c, null, { ...idle, compactAt: 367_000, compactions: 3 }, shrank, 60))[0]).toBe(
    'Context ███████░ 93% · 0 to auto-compact',
  )
  // Exactly at the point it is due too; two compactions are grey; a turn that changed nothing says nothing.
  const at = layout(s, c, null, { ...idle, compactAt: 372_000, compactions: 2 }, { ...shrank, ctxDelta: 0 })
  expect(layoutText(at)[0]).toBe('Context ███████░ 93% · 372k / 400k used · 0 to auto-compact · compacted 2×')
  expect(at.contextInfo.map(p => p.segs[0]?.color)).toEqual([undefined, 'warning', undefined])
  // Compaction off: no distance to it.
  expect(layoutText(layout(s, c, null, idle, null))).toEqual(['Context ███████░ 93% · 372k / 400k used'])
  // Yellow from the setting, red from 95%.
  const levelAt = (percent: number, contextWarn: number) =>
    layout(snapshot({ context: { window: 400_000, percent }, rateLimits: [] }, NOW, NOW), { ...c, contextWarn }, null, null, null).context?.level
  expect([levelAt(84, 85), levelAt(85, 85), levelAt(94, 85), levelAt(95, 85), levelAt(60, 50)]).toEqual(['ok', 'warn', 'warn', 'critical', 'warn'])
})

test('before the first response the context is an estimate, marked, and never past full', async () => {
  const s = snapshot(noReading, NOW, NOW)
  const c: Config = { ...DEFAULTS, showSession: false }
  const first = (act: Partial<Activity>, from = s) => layoutText(layout(from, c, null, { ...idle, ...act }, null))
  expect(first({ estimate: 37_400, compactAt: 367_000, model: 'claude-opus-5-6' })).toEqual([
    'Context █░░░░░░░ 9% · ~37k / 400k used · 330k to auto-compact · Opus 5.6',
  ])
  expect(first({ estimate: 450_000, compactAt: 367_000 })).toEqual(['Context ████████ 100% · ~450k / 400k used · 0 to auto-compact'])
  // A reading takes the estimate's place.
  const read = snapshot({ context: { window: 400_000, tokens: 100_000, percent: 25 }, rateLimits: [] }, NOW, NOW)
  expect(first({ estimate: 37_400 }, read)).toEqual(['Context ██░░░░░░ 25% · 100k / 400k used'])
  // Neither a reading nor an estimate, or no window to set one against: no line.
  expect(first({ model: 'claude-opus-5-6' })).toEqual([])
  expect(first({ estimate: 37_400 }, snapshot({ context: { window: 0 }, rateLimits: [] }, NOW, NOW))).toEqual([])
})

test('the session line: background tasks, a cache gone cold, a poor hit rate', async () => {
  const line = (more: Partial<Usage>, act: Partial<Activity>) =>
    layout(snapshot({ ...noReading, ...more }, NOW, NOW - 10 * 60_000), DEFAULTS, null, { ...idle, ...act }, null)
  const mostlyRead = { fresh: 1, cacheRead: 99, cacheWrite: 0 }
  // A cold cache says so, whatever was read from it before.
  const cold = line({ promptCache: { isWarm: false, ttl: '5m' } }, { turns: 1, agents: 2, input: mostlyRead })
  expect(layoutText(cold)).toEqual(['Session 10m · 1 turn · 2 background tasks running · cache expired'])
  expect(cold.other.map(p => p.segs[0]?.color)).toEqual([undefined, undefined, 'warning', 'warning'])
  // The hit rate: grey from 80%, yellow under it, red under 50%.
  const hit = (cacheRead: number) => line({ promptCache: { isWarm: true, ttl: '1h' } }, { input: { fresh: 100 - cacheRead, cacheRead, cacheWrite: 0 } })
  expect(layoutText(hit(79))).toEqual(['Session 10m · cache hits 79%'])
  expect([80, 79, 50, 49].map(n => hit(n).other[1]?.segs[0])).toEqual([
    { text: 'cache hits 80%', dim: true },
    { text: 'cache hits 79%', color: 'warning' },
    { text: 'cache hits 50%', color: 'warning' },
    { text: 'cache hits 49%', color: 'error' },
  ])
  // Time left only while there is some.
  const gone = line({ promptCache: { isWarm: true, ttl: '1h', expiresAt: NOW - 1000 } }, { input: mostlyRead })
  expect(layoutText(gone)).toEqual(['Session 10m · cache hits 99%'])
  // No input yet: no rate.
  expect(layoutText(line({ promptCache: { isWarm: true, ttl: '1h' } }, { turns: 1 }))).toEqual(['Session 10m · 1 turn'])
})

test('the cost shows when billed by the token, or when asked for', async () => {
  const limit = { kind: 'five_hour', percentUsed: 10, resetsAt: '2026-12-30T12:00:00Z' }
  const shown = (usd: number | undefined, showCost: Config['showCost'], rateLimits: Usage['rateLimits'] = []) =>
    showsCost(snapshot({ ...noReading, rateLimits, cost: usd === undefined ? undefined : { usd } }, NOW, NOW), { ...DEFAULTS, showCost })
  // auto: not on a subscription, which has limits, and not before anything is spent.
  expect([shown(3.2, 'auto'), shown(3.2, 'auto', [limit]), shown(0, 'auto'), shown(undefined, 'auto')]).toEqual([true, false, false, false])
  expect([shown(3.2, 'always', [limit]), shown(0, 'always'), shown(undefined, 'always')]).toEqual([true, true, false])
  expect([shown(3.2, 'never'), shown(3.2, 'never', [limit])]).toEqual([false, false])
  // On the session line, with a mark when a model's price is not known.
  const s = snapshot({ ...noReading, cost: { usd: 3.456, hasUnknownPrice: true } }, NOW, NOW - 10 * 60_000)
  expect(layoutText(layout(s, DEFAULTS, null, idle, null))).toEqual(['Session 10m · ~$3.46?'])
  // A resumed session has a cost before Claude Code reports its limits: those the account has say it is a subscription.
  const windows = { at: NOW, models: [], windows: [{ kind: 'five_hour', percent: 10, resetsAt: '2026-12-30T12:00:00Z' }] }
  const models = { at: NOW, models: [{ kind: 'model:fable', label: 'Fable', percent: 10 }], windows: [] }
  expect([windows, models, { at: NOW, models: [], windows: [] }, null].map(a => showsCost(s, DEFAULTS, a))).toEqual([false, false, true, true])
  expect(layoutText(layout(s, DEFAULTS, windows, idle, null))).toEqual(['5-hour █▒▒▒▒░░░ 10%', 'Session 10m'])
  expect(showsCost(s, { ...DEFAULTS, showCost: 'always' }, windows)).toBe(true)
})

test("a session's age is rounded down: it is never shown older than it is", async () => {
  const M = 60_000
  const aged = (ms: number, lang: Config['lang'] = 'en') =>
    layoutText(layout(snapshot(noReading, NOW, NOW - ms), { ...DEFAULTS, lang }, null, idle, null))[0]
  expect([59_000, M, M + 1000, 10 * M + 59_000].map(ms => aged(ms))).toEqual([
    'Session just started', 'Session 1m', 'Session 1m', 'Session 10m',
  ])
  // From three hours on, the whole hours gone by.
  expect([2 * H + 59 * M, 3 * H + M, 3 * H + 59 * M, 26 * H + 30 * M].map(ms => aged(ms))).toEqual([
    'Session 2h59m', 'Session 3h', 'Session 3h', 'Session 1d2h',
  ])
  expect(aged(3 * H + M, 'zh')).toBe('会话 3小时')
  // What is to come is rounded up still: a cache with 46m01s left is not gone in 46m.
  const s = snapshot({ ...noReading, promptCache: { isWarm: true, ttl: '1h', expiresAt: NOW + 46 * M + 1000 } }, NOW, NOW - 10 * M - 1000)
  expect(layoutText(layout(s, DEFAULTS, null, { ...idle, input: { fresh: 1, cacheRead: 99, cacheWrite: 0 } }, null))).toEqual([
    'Session 10m · cache hits 99% (47m left)',
  ])
})

test('a limit: its name, and the reset time it earns', async () => {
  const limits = (rateLimits: Usage['rateLimits'], c: Partial<Config> = {}, columns = 200, pace?: Parameters<typeof layout>[7]) =>
    layout(snapshot({ ...noReading, rateLimits }, NOW, NOW), { ...DEFAULTS, ...c }, null, null, null, columns, 'limits', pace)
  const text = (...args: Parameters<typeof limits>) => layoutText(limits(...args))
  // A kind not known here goes by what Claude Code calls it. A reset that is past, or not given, is not shown.
  const odd = [
    { kind: 'spend_limit', percentUsed: 40 },
    { kind: 'extra', percentUsed: 96, resetsAt: '2026-12-30T12:00:00Z' },
    { kind: 'five_hour', percentUsed: 103, resetsAt: '2026-12-30T09:00:00Z' },
    { kind: 'seven_day', percentUsed: 99.4 },
  ]
  expect(text(odd)).toEqual(['Spend ███░░░░░ 40%   extra ████████ 96% resets in 2h   5-hour ████████ 103%   Weekly ████████ 99.4%'])
  expect(text(odd, { lang: 'zh' })).toEqual(['消费额度 ███░░░░░ 40%   extra ████████ 96% 2小时后重置   5小时额度 ████████ 103%   本周额度 ████████ 99.4%'])
  expect(text(odd, {}, 60)).toEqual(['Spend 40%   extra 96%   5h 103%   Week 99.4%'])
  expect(text(odd, { lang: 'zh' }, 60)).toEqual(['消费 40%   extra 96%   5小时 103%   本周 99.4%'])

  // A calm limit shows no reset time; the thresholds say what is calm.
  const calm = [
    { kind: 'five_hour', percentUsed: 13, resetsAt: '2026-12-30T12:42:00Z' },
    { kind: 'seven_day', percentUsed: 30, resetsAt: '2026-12-31T10:00:00Z' },
  ]
  expect(text(calm)).toEqual(['5-hour █▒▒▒░░░░ 13%   Weekly ██▒▒▒▒▒░ 30%'])
  const strict = limits(calm, { limitWarn: 10, limitCritical: 20 })
  expect(layoutText(strict)).toEqual(['5-hour █▒▒▒░░░░ 13% resets in 2h42m   Weekly ██▒▒▒▒▒░ 30% resets in 1d'])
  expect(strict.limits.map(x => x.level)).toEqual(['warn', 'critical'])
  // The bars: without the even pace, without cells, in another style.
  expect(text(calm, { paceMark: false })).toEqual(['5-hour █░░░░░░░ 13%   Weekly ██░░░░░░ 30%'])
  expect(text(calm, { barWidth: 0 })).toEqual(['5-hour 13%   Weekly 30%'])
  expect(text(calm, { barWidth: 3, barStyle: 'dots' })).toEqual(['5-hour ○○○ 13%   Weekly ●○○ 30%'])
  // A line's cells differ by colour alone.
  expect(barText(42, 8, 'line')).toBe('━━━━━━━━')

  // A calm limit that will run out earns its reset time too; within the hour it is marked as soon.
  const fast = [{ kind: 'five_hour', percentUsed: 60, resetsAt: '2026-12-30T13:00:00Z' }]
  const paceOf = (before: number) => ({ five_hour: { resetsAt: fast[0]?.resetsAt, points: [[NOW - H, before], [NOW, 60]] as [number, number][] } })
  const soon = limits(fast, {}, 200, paceOf(10))
  expect(layoutText(soon)).toEqual(['5-hour █████░░░ 60% runs out in ~48m · resets in 3h'])
  expect(soon.limits[0]).toMatchObject({ level: 'ok', isSoon: true })
  const later = limits(fast, {}, 200, paceOf(45))
  expect(layoutText(later)).toEqual(['5-hour █████░░░ 60% runs out in ~2h40m · resets in 3h'])
  expect(later.limits[0]).toMatchObject({ level: 'ok', isSoon: false })
})

// A session with every line full, 1h52m into its 5-hour window and 18 minutes short of a day before the weekly resets.
const AT = Date.parse('2026-12-30T04:12:00Z')
const fable = { kind: 'model:fable', label: 'Fable', percent: 89.5, resetsAt: '2026-12-31T04:00:00Z' }
const full = snapshot(
  {
    context: { window: 1_000_000, tokens: 341_000 },
    rateLimits: [
      { kind: 'five_hour', percentUsed: 83, resetsAt: '2026-12-30T07:20:00Z' },
      { kind: 'seven_day', percentUsed: 72, resetsAt: '2026-12-31T04:00:00Z' },
    ],
    cost: { usd: 3.2 },
    promptCache: { isWarm: true, ttl: '1h', expiresAt: AT + 47 * 60_000 },
  },
  AT,
  AT - 56 * 60_000,
  400_000,
)
const account = { at: AT, windows: [], models: [fable] }
const busy: Activity = {
  turns: 10,
  tools: 0,
  agents: 1,
  model: 'Opus 5.5',
  effort: 'high',
  compactAt: 367_000,
  compactions: 1,
  input: { fresh: 1, cacheRead: 99, cacheWrite: 0 },
  repo: { name: 'my-app', branch: 'feat/x', isWorktree: false, changed: 3, added: 120, removed: 4, conflicts: 0, unpushed: 2 },
  peers: [
    { id: 'api', name: 'api', folder: '/code/api', startedAt: AT, doing: 'waiting', waitingFor: 'permission prompt' },
    { id: 'web', name: 'web', folder: '/code/web', startedAt: AT, doing: 'busy' },
  ],
}
const last: Turn = { durationMs: 8000, tools: 0, ctxDelta: 1300 }
const pace = { 'model:fable': { resetsAt: fable.resetsAt, points: [] } }
const drawn = (columns: number, c: Partial<Config> = {}, view: 'full' | 'limits' = 'full') =>
  layoutText(layout(full, { ...DEFAULTS, showCost: 'always', ...c }, account, busy, last, columns, view, pace))

/** Each of `steps` is drawn where it just fits, and the next one a column narrower. */
function givesWay(steps: readonly string[], lineAt: (columns: number) => string | undefined): void {
  steps.forEach((step, i) => {
    // The footer's indent takes four columns.
    const columns = cells(step) + 4
    expect(lineAt(columns)).toBe(step)
    if (i + 1 < steps.length) expect(lineAt(columns - 1)).toBe(steps[i + 1])
  })
}

test('the limits line gives way in steps: the names, the reset times, the bars, then the forecasts', async () => {
  const steps = [
    '5-hour ███████░ 83% runs out in ~23m · resets in 4h   Weekly ██████▒░ 72%   Fable weekly ███████░ 89.5% runs out in ~17h · resets in 24h',
    '5h ███████░ 83% runs out in ~23m · resets in 4h   Week ██████▒░ 72%   Fable ███████░ 89.5% runs out in ~17h · resets in 24h',
    '5h ███████░ 83% runs out in ~23m   Week ██████▒░ 72%   Fable ███████░ 89.5% runs out in ~17h',
    '5h ████░ 83% runs out in ~23m   Week ████▒ 72%   Fable ████░ 89.5% runs out in ~17h',
    '5h 83% runs out in ~23m   Week 72%   Fable 89.5% runs out in ~17h',
    '5h 83%   Week 72%   Fable 89.5%',
  ]
  givesWay(steps, columns => drawn(columns, {}, 'limits')[0])
  // Narrower than that there is no less to show: the line stays, and wraps.
  expect(drawn(20, {}, 'limits')).toEqual([steps.at(-1)])
})

test('the context and session lines give way a part at a time, what needs attention last', async () => {
  givesWay(
    [
      'Context ███████░ 85% · 341k / 400k used · 26k to auto-compact · compacted 1× · last turn +1.3k · Opus 5.5 (High)',
      'Context ███████░ 85% · 341k / 400k used · 26k to auto-compact · compacted 1× · last turn +1.3k',
      'Context ███████░ 85% · 341k / 400k used · 26k to auto-compact · compacted 1×',
      'Context ███████░ 85% · 341k / 400k used · 26k to auto-compact',
      'Context ███████░ 85% · 341k / 400k used',
      'Context ███████░ 85%',
      // Last, the bar.
      'Context 85%',
    ],
    columns => drawn(columns)[1],
  )
  givesWay(
    [
      'Session 56m · 10 turns · 1 background task running · cache hits 99% (47m left) · ~$3.20 · last turn 8s',
      'Session 56m · 10 turns · 1 background task running · cache hits 99% (47m left) · ~$3.20',
      'Session 56m · 1 background task running · cache hits 99% (47m left) · ~$3.20',
      'Session 56m · 1 background task running · ~$3.20',
      '1 background task running · ~$3.20',
      '1 background task running',
    ],
    columns => drawn(columns).find(x => x.includes('background task')),
  )
})

test('no line is wider than the terminal, from 200 columns down to 40, in both languages', async () => {
  for (const lang of ['en', 'zh'] as const) {
    expect(drawn(200, { lang })).toHaveLength(5)
    for (let columns = 200; columns >= 40; columns--) {
      for (const line of drawn(columns, { lang })) expect(cells(line)).toBeLessThanOrEqual(columns - 4)
    }
  }
})
