import { expect, test } from 'claude-code/testing'

import { DEFAULTS, type Config } from './config'
import { snapshot } from './figures'
import { record, runsOutIn } from './forecast'
import { layout, layoutText } from './layout'
import { cells } from './text'
import { nextLang, pickLang, span, spent } from './i18n'

const NOW = Date.parse('2026-12-30T10:00:00Z')
const H = 3_600_000
const fable = { kind: 'model:fable', label: 'Fable', percent: 80, resetsAt: '2026-12-31T04:00:00Z' } // 18h left

test('recent pace: 10 points in the last hour runs out in 2h, before the reset', async () => {
  const readings = { resetsAt: fable.resetsAt, points: [[NOW - H, 70], [NOW, 80]] as [number, number][] }
  expect(runsOutIn(fable, readings, NOW)).toBe(2 * H)
})

test('no recent pace: the window average stands in', async () => {
  // 7-day window started 6d6h ago (reset in 18h); 80% over 150h runs out in ~37.5h: after the reset.
  expect(runsOutIn(fable, undefined, NOW)).toBeUndefined()
  // A 5-hour window 4h in at 90%: 10 points more at 22.5/h is ~27m, before the reset in 1h.
  const five = { kind: 'five_hour', percent: 90, resetsAt: '2026-12-30T11:00:00Z' }
  expect(Math.round((runsOutIn(five, undefined, NOW) ?? 0) / 60_000)).toBe(27)
})

test('quiet cases: low use, past 100%, no reset, slow pace', async () => {
  expect(runsOutIn({ ...fable, percent: 20 }, undefined, NOW)).toBeUndefined()
  expect(runsOutIn({ ...fable, percent: 100 }, undefined, NOW)).toBeUndefined()
  expect(runsOutIn({ kind: 'seven_day', percent: 90 }, undefined, NOW)).toBeUndefined()
  const slow = { resetsAt: fable.resetsAt, points: [[NOW - H, 79.5], [NOW, 80]] as [number, number][] }
  expect(runsOutIn(fable, slow, NOW)).toBeUndefined()
})

test('readings start over in a new window and age out', async () => {
  let p = record({}, [fable], NOW - 4 * H)
  p = record(p, [fable], NOW)
  expect(p['model:fable']?.points).toEqual([[NOW, 80]])
  p = record(p, [{ ...fable, resetsAt: '2027-01-07T04:00:00Z', percent: 1 }], NOW + 60_000)
  expect(p['model:fable']?.points).toEqual([[NOW + 60_000, 1]])
})

test('the forecast shows on the limits line, with the reset time', async () => {
  const s = snapshot({ context: { window: 400_000 }, rateLimits: [] }, NOW, NOW)
  const a = { at: NOW, models: [fable], windows: [] }
  const pace = { 'model:fable': { resetsAt: fable.resetsAt, points: [[NOW - H, 70], [NOW, 80]] as [number, number][] } }
  const zh: Config = { ...DEFAULTS, lang: 'zh' }
  expect(layoutText(layout(s, zh, a, null, null, 200, 'limits', pace))).toEqual([
    'Fable本周 ██████▒░ 80% 约2小时后用完 · 18小时后重置',
  ])
})

test('a limit at its critical level reminds when it resets', async ($, on) => {
  const notes: string[] = []
  on('clock.now', () => ({ value: NOW }))
  on('ui.toast', () => ({ value: undefined }))
  on('ui.notify', (_, e) => {
    notes.push(e.text)
    return { value: { isSent: true, channel: 'terminal_bell' } }
  })
  on('session.usage', () => ({ value: { startedAt: NOW, context: { window: 400_000 }, rateLimits: [] } }))
  on('session.measure', (_, e) => ({ changed: e.changed }))
  // The test's clock.after runs the timer at once.
  on('clock.after', () => ({ value: undefined }))
  const hot = { kind: 'five_hour', percentUsed: 97, resetsAt: '2026-12-30T11:00:00Z' }
  await $.session.measure({ context: { window: 400_000 }, rateLimits: [hot], changed: ['rateLimits'] })
  await $.session.measure({ context: { window: 400_000 }, rateLimits: [hot], changed: ['rateLimits'] })
  expect(notes).toEqual(['Claude 5-hour limit has reset'])
})

test('compactions of the main conversation are counted, each once', async ($, on) => {
  let now = NOW
  on('clock.now', () => ({ value: now }))
  on('clock.after', () => ({ value: undefined }))
  on('session.measure', (_, e) => ({ changed: e.changed }))
  on('classic.PostCompact', () => ({}))
  on('session.append', (_, e, next) => next(e))
  await $.session.measure({ context: { window: 400_000, tokens: 100_000, percent: 25 }, rateLimits: [], changed: ['context'] })
  const boundary = {
    door: 'compaction' as const,
    origin: { kind: 'engine' as const },
    uuid: 'b1',
    message: { type: 'system' as const, name: 'compact_boundary', content: [] },
  }
  // One compaction sends both signals: counted once.
  await $.session.append(boundary)
  await $.classic.PostCompact({ trigger: 'auto', compact_summary: 'summary' })
  now += 10 * 60_000
  await $.classic.PostCompact({ trigger: 'manual', compact_summary: 'summary', agent_id: 'a1' })
  // A plugin that swallows PostCompact leaves the boundary row.
  await $.session.append({ ...boundary, uuid: 'b2' })

  const ui = await $.ui.mount({
    plugin: 'cc-cockpit',
    surface: 'terminal',
    component: 'PromptHint',
    props: { isDraft: false, isWorking: false, hint: '' },
  })
  const drawn = JSON.stringify(await ui.find({ type: 'Box' }))
  expect(drawn).toContain('compacted 2×')
  await ui.unmount()
})

test('long spans round up to the hour; short ones keep minutes', async () => {
  expect(span(16 * H + 55 * 60_000, 'zh')).toBe('17小时')
  expect(span(23 * H + 54 * 60_000, 'zh')).toBe('24小时')
  expect(span(2 * H + 5 * 60_000, 'zh')).toBe('2小时5分')
  expect(span(16 * H + 55 * 60_000, 'en')).toBe('17h')
  expect(span(26 * H, 'zh')).toBe('1天2小时')
})

test('the lines fit narrow windows (67 and 54 columns), footer indent included', async () => {
  const now = Date.parse('2026-12-30T04:12:00Z')
  const s = snapshot(
    {
      context: { window: 1_000_000, tokens: 341_000 },
      rateLimits: [
        { kind: 'five_hour', percentUsed: 6, resetsAt: '2026-12-30T07:20:00Z' },
        { kind: 'seven_day', percentUsed: 72, resetsAt: '2026-12-31T04:00:00Z' },
      ],
    },
    now,
    now - 56 * 60_000,
    400_000,
  )
  const a = { at: now, windows: [], models: [{ ...fable, percent: 89.5 }] }
  const act = { turns: 10, tools: 0, agents: 0, model: 'Opus 5.5', compactAt: 367_000, input: { fresh: 1, cacheRead: 99, cacheWrite: 0 } }
  const turn = { durationMs: 8000, tools: 0, ctxDelta: 1300 }
  const zh: Config = { ...DEFAULTS, lang: 'zh' }
  const pace = { 'model:fable': { resetsAt: fable.resetsAt, points: [] } }
  for (const columns of [67, 54]) {
    for (const line of layoutText(layout(s, zh, a, act, turn, columns, 'full', pace))) {
      expect(cells(line)).toBeLessThanOrEqual(columns - 4)
    }
  }
  expect(layoutText(layout(s, zh, a, act, turn, 67, 'full', pace))).toEqual([
    '上下文 ███████░ 85% · 已用 341k / 400k · 距自动压缩 26k',
    '5小时 6%   本周 72%   Fable 89.5% 约17小时后用完',
    '会话 56分钟 · 10轮对话 · 缓存命中 99% · 上一轮 8秒',
  ])
})

test('language arguments', async () => {
  expect(nextLang('zh', '')).toBe('en')
  expect(nextLang('en', '')).toBe('zh')
  expect(nextLang('en', '中文')).toBe('zh')
  expect(nextLang('zh', 'English')).toBe('en')
  expect(nextLang('zh', 'auto')).toBe('auto')
  expect(nextLang('zh', 'fr')).toBeUndefined()
})

test('the language to start in: chosen, then the setting, then the locale', async () => {
  expect(pickLang('zh', 'english', 'en_US.UTF-8')).toBe('zh')
  expect(pickLang('auto', '简体中文', 'en_US.UTF-8')).toBe('zh')
  expect(pickLang('auto', 'Simplified Chinese', undefined)).toBe('zh')
  expect(pickLang('auto', 'zh-CN', undefined)).toBe('zh')
  expect(pickLang('auto', 'french', 'zh_CN.UTF-8')).toBe('en')
  expect(pickLang('auto', undefined, 'zh_CN.UTF-8')).toBe('zh')
  expect(pickLang('auto', undefined, 'C.UTF-8')).toBe('en')
  expect(pickLang('auto', undefined, undefined)).toBe('en')
})

test('spans and lengths, in both languages', async () => {
  const D = 24 * H
  expect([D + 4 * H + 5 * 60_000, 2 * H + 5 * 60_000, 3 * H + 60_000, 90_000, 45_000].map(ms => span(ms, 'en'))).toEqual(['1d4h', '2h05m', '4h', '2m', '45s'])
  expect([D + 4 * H + 5 * 60_000, 2 * H + 5 * 60_000, 3 * H + 60_000, 90_000, 45_000].map(ms => span(ms, 'zh'))).toEqual(['1天4小时', '2小时5分', '4小时', '2分钟', '45秒'])
  expect([26 * H + 3 * 60_000, 144_000, 45_000].map(ms => spent(ms, 'en'))).toEqual(['26h03m', '2m24s', '45s'])
  expect([26 * H + 3 * 60_000, 144_000, 45_000].map(ms => spent(ms, 'zh'))).toEqual(['26小时3分', '2分24秒', '45秒'])
})
