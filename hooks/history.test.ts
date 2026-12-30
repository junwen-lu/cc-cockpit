import type { On } from 'claude-code'
import { expect, test, type Engine } from 'claude-code/testing'

import { addBags, addToDay, dayIn, dayOf, historyText, keyOf, projectNames, readDay, readHistoryArg, type Day } from './history'

const at = (y: number, m: number, d: number, h = 12) => new Date(y, m - 1, d, h).getTime()
const NOW = at(2026, 12, 30)

test('days are the calendar\'s, here', async () => {
  expect(dayOf(at(2026, 12, 30, 0))).toBe('2026-12-30')
  expect(dayOf(at(2026, 12, 30, 23))).toBe('2026-12-30')
  expect(dayOf(at(2027, 1, 2, 0), 3)).toBe('2026-12-30')
  expect([dayIn(keyOf('2026-12-30')), dayIn('view')]).toEqual(['2026-12-30', undefined])
})

test('/gauge-history takes days or clear', async () => {
  expect(['', '30', '1', '999', ' Clear '].map(readHistoryArg)).toEqual([7, 30, 1, 90, 'clear'])
  expect(['0', '-3', '1.5', 'week'].map(readHistoryArg)).toEqual([undefined, undefined, undefined, undefined])
})

test('what is spent adds up by project and model; a damaged store reads as nothing', async () => {
  const one = { usd: 1, input: 10, output: 5, cacheRead: 100, cacheWrite: 8 }
  const two = { usd: 2, input: 20, output: 10, cacheRead: 200, cacheWrite: 16 }
  const bag = addBags({ a: one }, { a: one, b: one })
  expect(bag).toEqual({ a: two, b: one })
  expect(addToDay({ '/p': { a: one }, '/q': { a: one } }, '/p', { a: one })).toEqual({ '/p': { a: two }, '/q': { a: one } })
  // Names that objects have of their own are names like any other.
  expect(addToDay({}, 'constructor', { a: one })).toEqual({ constructor: { a: one } } as never)
  expect([undefined, null, 'x', [1]].map(readDay)).toEqual([{}, {}, {}, {}])
  expect(readDay({ '/p': { a: { usd: 'x', input: -1, output: 3 }, b: 2 }, '/q': 1 })).toEqual({ '/p': { a: { usd: 0, input: 0, output: 3, cacheRead: 0, cacheWrite: 0 } } })
})

test('projects go by their folder, with the parent where two share a name', async () => {
  expect([...projectNames(['/a/web', '/b/web', '/c/api', 'C:\\code\\app']).values()]).toEqual(['a/web', 'b/web', 'api', 'app'])
})

const spent = (usd: number, cacheRead = 9000) => ({ usd, input: 1000, output: 100, cacheRead, cacheWrite: 800 })
const DAYS = new Map<string, Day>([
  ['2026-12-28', { '/code/api': { 'claude-opus-5-5': spent(8) } }],
  ['2026-12-30', { '/code/web': { 'claude-opus-5-5': spent(1), 'claude-haiku-5-5': spent(0.001, 0) }, '/code/api': { 'claude-opus-5-5[1m]': spent(1) } }],
])

test('the report: today, the days with any use, projects and models by cost', async () => {
  const text = historyText(DAYS, 7, NOW, '2026-12-28', 'en')
  expect(text).toContain('- **Today**: $2.00 · ↑in 3.0k ↓out 300')
  expect(text).toContain('- **Last 7 days**: $10.00 · ↑in 4.0k ↓out 400 (recorded since 2026-12-28)')
  expect(text).toContain(['12-28  Mon    ■■■■■■■■■■  $8.00  ↑in 1.0k ↓out 100  cache hits 90%', '12-30  Today  ■■■         $2.00  ↑in 3.0k ↓out 300  cache hits 86%'].join('\n'))
  expect(text).toContain(['api  $9.00  90%  ↑in 2.0k ↓out 200  cache hits 90%', 'web  $1.00  10%  ↑in 2.0k ↓out 200  cache hits 82%'].join('\n'))
  expect(text).toContain('- **Cache hit rate**: 87% (read 27k, written 3.2k, uncached 800)')
  // One model under two ids is one row.
  expect(text).toContain(['Opus 5.5   $10.00  100%  ↑in 3.0k ↓out 300  cache hits 90%', 'Haiku 5.5  <$0.01    0%  ↑in 1.0k ↓out 100  cache hits 0%'].join('\n'))
  // A shorter span leaves older days out.
  expect(historyText(DAYS, 1, NOW, '2026-12-28', 'en')).not.toContain('12-28')
  expect(historyText(new Map(), 7, NOW, undefined, 'zh')).toContain('还没有用量记录')
})

test('many projects: the dearest, and the others in one row', async () => {
  const day: Day = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`/code/p${i}`, { m: spent(12 - i) }]))
  const text = historyText(new Map([['2026-12-30', day]]), 7, NOW, '2026-12-30', 'zh')
  expect(text).toContain('p6')
  expect(text).not.toContain('p7')
  expect(text).toContain('其他 5 个')
})

/** A store as the engine keeps it: values with versions, refusing a write on an older one. */
function fakeStore(on: On) {
  const kept = new Map<string, { value: unknown; version: number }>()
  on('store.get', (_, e) => {
    const x = kept.get(e.key)
    return e.isVersioned ? { value: x?.value, version: x?.version ?? 0 } : { value: x?.value }
  })
  on('store.set', (_, e) => {
    const version = kept.get(e.key)?.version ?? 0
    if (e.ifVersion !== undefined && e.ifVersion !== version) return { value: { isSet: false, version } }
    kept.set(e.key, { value: JSON.parse(JSON.stringify(e.value)), version: version + 1 })
    return { value: { isSet: true, version: version + 1 } }
  })
  on('store.delete', (_, e) => {
    kept.delete(e.key)
    return { value: undefined } as never
  })
  on('store.keys', () => ({ value: [...kept.keys()] }))
  return kept
}

const ask = ($: Engine, args = '') =>
  $.command.run({ command: 'gauge-history', args, origin: { kind: 'composer' }, presentation: { isFullscreen: false, columns: 120 } })

/** A session in /code/web whose requests cost what `step` says. */
function session($: Engine, on: On, startUsd = 0) {
  const now = { usd: startUsd, at: NOW }
  let request = { usd: 0, isAnswered: true }
  on('clock.now', () => ({ value: now.at }))
  on('clock.after', () => ({ value: undefined }))
  on('session.usage', () => ({
    value: { context: { window: 400_000, tokens: 1000, percent: 1 }, rateLimits: [], cost: { usd: now.usd }, startedAt: NOW },
  }))
  on('session.repo', () => ({ value: { root: '/code/web', remote: null, internal: false, name: null } }))
  on('session.end', (_, e) => ({ sessionId: e.sessionId }))
  on('turn.start', (_, e) => ({ turnId: e.turnId }))
  on('turn.complete', () => ({ text: '' }))
  on('turn.step', async function* (_, e) {
    now.usd += request.usd
    const usage = { model: e.model, input_tokens: 60, cache_creation_input_tokens: 40, cache_read_input_tokens: 5000, output_tokens: 10 }
    return { turnId: e.turnId, index: e.index, answer: '', toolUses: [], stopReason: 'end_turn', usage: request.isAnswered ? usage : null } as never
  })
  return {
    now,
    start: (turnId: string) => $.turn.start({ text: 'hi', turnId }),
    step: async (usd: number, model = 'claude-opus-5-5', agentId?: string, isAnswered = true) => {
      request = { usd, isAnswered }
      for await (const _ of $.turn.step({ turnId: 't', index: 0, model, messageCount: 1, agentId } as never) as AsyncIterable<unknown>) void _
    },
    complete: (turnId: string) => $.turn.complete({ answer: '', durationMs: 1000, isAborted: false, turnId, reason: 'answer' }),
    end: (reason: 'clear' | 'other') => $.session.end({ reason, sessionId: 's', resume: { id: 's' } } as never),
  }
}

const TODAY = keyOf(dayOf(NOW))
const usdOf = (day: unknown, project = '/code/web'): Record<string, number> =>
  Object.fromEntries(Object.entries(readDay(day)[project] ?? {}).map(([model, x]) => [model, Math.round(x.usd * 100) / 100]))

test('a turn is kept by model, and not what a resumed session had cost before', async ($, on) => {
  const kept = fakeStore(on)
  const s = session($, on, 40)
  await s.start('t1')
  await s.step(1)
  await s.step(0.25, 'claude-haiku-5-5', 'a1')
  await s.step(0.5)
  // A request that failed: what it cost goes with the model before it.
  await s.step(0.1, 'claude-opus-5-5', undefined, false)
  await s.complete('t1')
  expect(usdOf(kept.get(TODAY)?.value)).toEqual({ 'claude-opus-5-5': 1.6, 'claude-haiku-5-5': 0.25 })
  expect(readDay(kept.get(TODAY)?.value)['/code/web']?.['claude-opus-5-5']).toMatchObject({ input: 200, output: 20, cacheRead: 10_000, cacheWrite: 80 })

  // Another session wrote the same day meanwhile, one project of its own.
  const { value, version } = kept.get(TODAY)!
  kept.set(TODAY, { value: addToDay(readDay(value), '/code/api', { m: spent(3) }), version: version + 1 })
  await s.start('t2')
  await s.step(1)
  await s.complete('t2')
  expect(usdOf(kept.get(TODAY)?.value)['claude-opus-5-5']).toBe(2.6)
  expect(usdOf(kept.get(TODAY)?.value, '/code/api')).toEqual({ m: 3 })
  expect((await ask($)).text).toContain('**Today**: $5.85')
})

test('/clear keeps what was spent and starts over from the new cost', async ($, on) => {
  const kept = fakeStore(on)
  const s = session($, on)
  await s.start('t1')
  await s.step(2)
  await s.end('clear') // before the turn was done
  s.now.usd = 0
  await s.start('t2')
  await s.step(0.5)
  await s.complete('t2')
  // A resume into a session that had cost more.
  await s.end('other')
  s.now.usd = 90
  await s.start('t3')
  await s.step(1)
  await s.complete('t3')
  expect(usdOf(kept.get(TODAY)?.value)).toEqual({ 'claude-opus-5-5': 3.5 })
})

test('a store that is busy loses nothing: it is kept with the next turn', async ($, on) => {
  let isBusy = true
  const kept = new Map<string, unknown>()
  on('store.keys', () => ({ value: [...kept.keys()] }))
  on('store.get', (_, e) => ({ value: kept.get(e.key), version: kept.has(e.key) ? 1 : 0 }))
  on('store.set', (_, e) => {
    if (!isBusy) kept.set(e.key, e.value)
    return { value: { isSet: !isBusy, version: 1 } }
  })
  const s = session($, on)
  await s.start('t1')
  await s.step(1)
  await s.complete('t1')
  expect(kept.size).toBe(0)
  isBusy = false
  await s.start('t2')
  await s.step(2)
  await s.complete('t2')
  expect(usdOf(kept.get(TODAY))).toEqual({ 'claude-opus-5-5': 3 })
})

test('days past the limit go, other keys stay; clear erases the history alone', async ($, on) => {
  const kept = fakeStore(on)
  kept.set(keyOf(dayOf(NOW, 90)), { value: {}, version: 1 })
  kept.set(keyOf(dayOf(NOW, 89)), { value: {}, version: 1 })
  kept.set('view', { value: 'full', version: 1 })
  const s = session($, on)
  await s.start('t1')
  await s.step(1)
  await s.complete('t1')
  expect([...kept.keys()].sort()).toEqual([keyOf(dayOf(NOW, 89)), TODAY, 'view'].sort())
  expect((await ask($, 'week')).text).toContain('Unknown argument "week"')
  expect((await ask($, 'clear')).text).toBe('Usage history erased.')
  expect([...kept.keys()]).toEqual(['view'])
  expect((await ask($)).text).toContain('No usage on record')
})
