import { expect, test } from 'claude-code/testing'

import { DEFAULTS, readConfig, type Config } from './config'
import { details } from './details'
import { crossings, hitRate, snapshot, type Usage } from './figures'
import { evenPercent } from './forecast'
import { barPieces, barText, layout, layoutText, nextView } from './layout'
import { modelName, modelSegs, speedColor, tokens, usdColor } from './text'

const NOW = Date.parse('2026-12-30T10:00:00Z')

const sub: Usage = {
  context: { window: 200_000, tokens: 84_000, percent: 42 },
  rateLimits: [
    { kind: 'five_hour', percentUsed: 83, resetsAt: '2026-12-30T12:05:00Z' },
    { kind: 'seven_day', percentUsed: 61, resetsAt: '2027-01-02T14:00:00Z' },
  ],
  cost: { usd: 3.2 },
  promptCache: { isWarm: true, ttl: '1h', expiresAt: NOW + 47 * 60_000 },
}

test('bars', async () => {
  expect(barText(42, 8, 'block')).toBe('███░░░░░')
  expect(barText(13, 8, 'block', 46)).toBe('█▒▒▒░░░░')
  expect(barText(42, 8, 'dots')).toBe('●●●○○○○○')
  expect(barText(13, 5, 'shade', 46)).toBe('▰▱▱▱▱')
  expect(barText(120, 4, 'block')).toBe('████')
  expect(barText(42, 0, 'block')).toBe('')
})

test('config: user values, clamped, defaults filled in', async () => {
  const c = readConfig({ limitWarn: 70, barWidth: 99, showCost: 'bogus' })
  expect(c.limitWarn).toBe(70)
  expect(c.barWidth).toBe(40)
  expect(c.showCost).toBe('auto')
  expect(c.limitCritical).toBe(95)
})

test('crossings follow configured thresholds', async () => {
  const s = snapshot(sub, NOW, NOW - 42 * 60_000)
  expect(crossings(s, DEFAULTS).map(c => c.text)).toEqual(['Claude 5-hour limit at 83%, resets in 2h05m'])
  expect(crossings(s, { ...DEFAULTS, limitWarn: 90 })).toEqual([])
})

test('details lists context categories, limits, cache and cost', async () => {
  const s = snapshot(sub, NOW, NOW - 42 * 60_000)
  const text = details(s, DEFAULTS, [{ name: 'Messages', tokens: 60_000 }, { name: 'Empty', tokens: 0 }], ['ttl_expired_5m'])
  expect(text).toContain('42%, 84k / 200k tokens used')
  expect(text).toContain('  - Messages: 60k')
  expect(text).not.toContain('Empty')
  expect(text).toContain('**5-hour**: 83% used')
  expect(text).toContain('warm, expires in 47m (TTL 1h); last miss: ttl_expired_5m')
  expect(text).toContain('not billed')
  // Before Claude Code reports its limits, those the account has say it is a subscription.
  const early = snapshot({ ...sub, rateLimits: [] }, NOW, NOW)
  const account = { at: NOW, models: [], windows: [{ kind: 'five_hour', percent: 83 }] }
  expect(details(early, DEFAULTS, [], undefined, account)).toContain('~$3.20 (estimate; usage inside a subscription is not billed)')
  expect(details(early, DEFAULTS, [], undefined)).toContain('~$3.20 (estimate, not your bill)')
})

test('layout: context, limits and the rest, a line each, in Chinese and English', async () => {
  const s = snapshot(sub, NOW, NOW - 33 * 60_000)
  const act = {
    turns: 2,
    tools: 9,
    agents: 0,
    model: 'Opus 5.5',
    effort: 'high',
    compactAt: 320_000,
    input: { fresh: 10_000, cacheRead: 180_000, cacheWrite: 10_000 },
  }
  const turn = {
    durationMs: 144_000,
    tools: 7,
    ctxDelta: 19_000,
    tokens: { input: 1200, output: 1800, cacheRead: 60_000, cacheWrite: 900 },
  }
  const zh: Config = { ...DEFAULTS, lang: 'zh' }
  expect(layoutText(layout(s, zh, null, act, turn))).toEqual([
    '上下文 ███░░░░░ 42% · 已用 84k / 200k · 距自动压缩 236k · 上一轮 +19k · Opus 5.5 (高)',
    '5小时额度 ███████░ 83% 2小时5分后重置   本周额度 █████░░░ 61%',
    '会话 33分钟 · 2轮对话 · 缓存命中 90%（剩 47分钟） · 上一轮 2分24秒',
  ])
  expect(layoutText(layout(s, DEFAULTS, null, act, turn))).toEqual([
    'Context ███░░░░░ 42% · 84k / 200k used · 236k to auto-compact · last turn +19k · Opus 5.5 (High)',
    '5-hour ███████░ 83% resets in 2h05m   Weekly █████░░░ 61%',
    'Session 33m · 2 turns · cache hits 90% (47m left) · last turn 2m24s',
  ])
  // Narrow terminals drop the bars; the summary can be turned off.
  const narrow = layout(s, { ...zh, showSession: false, showLastTurn: false }, null, act, turn, 50)
  expect(layoutText(narrow)).toEqual(['上下文 ███░░░░░ 42% · 已用 84k / 200k', '5小时 83% 2小时5分后重置   本周 61%'])
  // The quick views.
  expect(layoutText(layout(s, DEFAULTS, null, act, turn, 200, 'limits'))).toEqual([
    '5-hour ███████░ 83% resets in 2h05m   Weekly █████░░░ 61%',
  ])
  expect(layoutText(layout(s, DEFAULTS, null, act, turn, 200, 'off'))).toEqual([])
  // In the cache's last five minutes the countdown turns yellow.
  const late = layout(snapshot(sub, NOW + 44 * 60_000, NOW - 33 * 60_000), zh, null, act, turn)
  const cache = late.other.find(p => p.segs[0]?.text.startsWith('缓存命中'))
  expect(cache?.segs[1]).toEqual({ text: '（剩 3分钟）', color: 'warning' })
  expect(tokens(950)).toBe('950')
  // The model in its family's colour; effort yellow at xhigh and max.
  expect(modelSegs('Opus 5.5', 'high', false, 'en')).toEqual([{ text: 'Opus 5.5', color: 'claude' }, { text: ' (High)', dim: true }])
  expect(modelSegs('Fable 5.2', 'xhigh', false, 'en')).toEqual([{ text: 'Fable 5.2', color: 'merged' }, { text: ' (XHigh)', color: 'warning' }])
  expect(modelSegs('Opus 5.5', 'xhigh', true, 'en')).toEqual([{ text: 'Opus 5.5', color: 'claude' }, { text: ' (UltraCode)', color: 'warning' }])
  expect([98, 50, 49, 20, 19].map(n => speedColor(n, DEFAULTS))).toEqual(['success', 'success', 'warning', 'warning', 'error'])
  expect(['low', 'medium', 'high', 'xhigh', 'max', 'new'].map(x => modelSegs('Opus 5.5', x, false, 'zh')[1]?.text)).toEqual([
    ' (低)', ' (中)', ' (高)', ' (超高)', ' (最高)', ' (new)',
  ])
  // An id without a label reads, and is coloured, like the others.
  expect(modelSegs('claude-opus-5-6', 'medium', false, 'en')).toEqual([{ text: 'Opus 5.6', color: 'claude' }, { text: ' (Medium)', dim: true }])
  expect(modelSegs('claude-sonnet-5[1m]', undefined, false, 'en')).toEqual([{ text: 'Sonnet 5', color: 'suggestion' }])
  expect(modelSegs('claude-haiku-4-5-20251001', undefined, false, 'en')).toEqual([{ text: 'Haiku 4.5', color: 'ide' }])
  // Bedrock's and Vertex's names, and a family not known here.
  expect(modelName('us.anthropic.claude-opus-5-6-v1:0')).toBe('Opus 5.6')
  expect(modelName('anthropic.claude-sonnet-4-5-20250929-v1:0')).toBe('Sonnet 4.5')
  expect(modelName('claude-opus-4-1@20250805')).toBe('Opus 4.1')
  expect(modelSegs('claude-newfamily-6', undefined, false, 'en')).toEqual([{ text: 'Newfamily 6', dim: true }])
  expect(modelName('my-gateway/some-model')).toBe('my-gateway/some-model')
  expect(modelSegs('claude-custom', undefined, false, 'en')).toEqual([{ text: 'claude-custom', dim: true }])
  expect(tokens(1_250_000)).toBe('1.3M')
})

test('context follows the compaction window, as /context does', async () => {
  const u: Usage = { context: { window: 1_000_000, tokens: 286_000, percent: 29 }, rateLimits: [] }
  const s = snapshot(u, NOW, NOW, 400_000)
  expect(s.ctx).toBe(72)
  expect(s.ctxWindow).toBe(400_000)
  // No compaction window, or one no smaller than the model's: the engine's figures stand.
  expect(snapshot(u, NOW, NOW).ctx).toBe(29)
  expect(snapshot(u, NOW, NOW, 2_000_000).ctxWindow).toBe(1_000_000)
  const zh: Config = { ...DEFAULTS, lang: 'zh' }
  expect(layoutText(layout(s, zh, null, null, null))[0]).toBe('上下文 ██████░░ 72% · 已用 286k / 400k')
})

test('view cycling and naming', async () => {
  expect(nextView('full', '')).toBe('limits')
  expect(nextView('limits', ' ')).toBe('off')
  expect(nextView('off', '')).toBe('full')
  expect(nextView('full', 'OFF')).toBe('off')
  expect(nextView('full', 'tiny')).toBeUndefined()
  expect(hitRate({ fresh: 0, cacheRead: 0, cacheWrite: 0 })).toBeUndefined()
})

test('/gauge-view switches and remembers the view', async ($, on) => {
  on('clock.now', () => ({ value: NOW }))
  on('clock.after', () => ({ value: undefined }))
  on('ui.toast', () => ({ value: undefined }))
  on('session.measure', (_, e) => ({ changed: e.changed }))
  on('command.run', () => ({ text: '' }))
  const stored: Record<string, unknown> = {}
  on('store.set', (_, e) => {
    stored[e.key] = e.value
    return { value: { isSet: true, version: 1 } }
  })
  await $.session.measure({ ...sub, changed: ['context', 'rateLimits'] })

  const ran = await $.command.run({
    command: 'gauge-view',
    args: '',
    origin: { kind: 'composer' },
    presentation: { isFullscreen: false, columns: 120 },
  })
  expect(ran.text).toBe('Usage gauge: limits line only.')
  expect(stored.view).toBe('limits')

  const ui = await $.ui.mount({
    plugin: 'cc-cockpit',
    surface: 'terminal',
    component: 'PromptHint',
    props: { isDraft: false, isWorking: false, hint: '⏵⏵ bypass permissions on' },
  })
  const drawn = JSON.stringify(await ui.find({ type: 'Box' }))
  expect(drawn).toContain('83%')
  expect(drawn).not.toContain('Session')
  expect(drawn).not.toContain('Context')
  await ui.unmount()
})

for (const surface of ['terminal', 'desktop'] as const) {
  test(`gauges draw under the hint line (${surface})`, async ($, on) => {
    on('clock.now', () => ({ value: NOW }))
    on('ui.toast', () => ({ value: undefined }))
    on('clock.after', () => ({ value: undefined }))
    on('session.measure', (_, e) => ({ changed: e.changed }))
    await $.session.measure({ ...sub, changed: ['context', 'rateLimits'] })

    const ui = await $.ui.mount({
      plugin: 'cc-cockpit',
      surface,
      component: 'PromptHint',
      props: { isDraft: false, isWorking: false, hint: '⏵⏵ bypass permissions on' },
    })
    const text = JSON.stringify(await ui.find({ type: 'Box' }))
    expect(text).toContain('42%')
    expect(text).toContain('83%')
    expect(text).toContain('resets in 2h05m')
    await ui.unmount()
  })
}

test('with showOnDesktop off the gauges draw in the terminal only', { options: { showOnDesktop: false } }, async ($, on) => {
  on('clock.now', () => ({ value: NOW }))
  on('ui.toast', () => ({ value: undefined }))
  on('clock.after', () => ({ value: undefined }))
  on('session.measure', (_, e) => ({ changed: e.changed }))
  await $.session.measure({ ...sub, changed: ['context', 'rateLimits'] })
  const under = async (surface: 'terminal' | 'desktop') => {
    const ui = await $.ui.mount({
      plugin: 'cc-cockpit',
      surface,
      component: 'PromptHint',
      props: { isDraft: false, isWorking: false, hint: '' },
    })
    // Nothing to find when the mod adds nothing to the hint.
    const text = JSON.stringify(await ui.find({ type: 'Box' })) ?? ''
    await ui.unmount()
    return text
  }
  expect(await under('desktop')).not.toContain('42%')
  expect(await under('terminal')).toContain('42%')
})

for (const noColor of [undefined, '1']) {
  test(`a bar's cells differ by colour, or by glyph when NO_COLOR is ${noColor ?? 'not set'}`, async ($, on) => {
    on('clock.now', () => ({ value: NOW }))
    on('ui.toast', () => ({ value: undefined }))
    on('clock.after', () => ({ value: undefined }))
    on('env.get', (_, e) => ({ value: e.name === 'NO_COLOR' ? noColor : undefined }))
    on('session.measure', (_, e) => ({ changed: e.changed }))
    await $.session.measure({ ...sub, changed: ['context', 'rateLimits'] })
    const ui = await $.ui.mount({
      plugin: 'cc-cockpit',
      surface: 'terminal',
      component: 'PromptHint',
      props: { isDraft: false, isWorking: false, hint: '' },
    })
    const text = JSON.stringify(await ui.find({ type: 'Box' }))
    expect(text.includes('■')).toBe(!noColor)
    expect(text.includes('░')).toBe(!!noColor)
    await ui.unmount()
  })
}

test('measure toasts a crossing once', async ($, on) => {
  const toasts: string[] = []
  on('clock.now', () => ({ value: NOW }))
  on('ui.toast', (_, e) => {
    toasts.push(e.text)
    return { value: undefined }
  })
  on('clock.after', () => ({ value: undefined }))
  on('session.measure', (_, e) => ({ changed: e.changed }))
  await $.session.measure({ ...sub, changed: ['rateLimits'] })
  await $.session.measure({ ...sub, changed: ['rateLimits'] })
  expect(toasts).toEqual(['Claude 5-hour limit at 83%, resets in 2h05m'])
})

test('/gauge-lang switches the language, keeps it, and auto goes back to the settings', async ($, on) => {
  const stored = new Map<string, unknown>()
  on('store.get', (_, e) => ({ value: stored.get(e.key) }))
  on('store.set', (_, e) => {
    stored.set(e.key, e.value)
    return { value: { isSet: true, version: 1 } }
  })
  on('store.delete', (_, e) => {
    stored.delete(e.key)
    return { value: undefined }
  })
  const run = (args: string) =>
    $.command.run({
      command: 'gauge-lang',
      args,
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 120 },
    })
  expect(await run('zh')).toMatchObject({ text: '用量显示语言：中文。' })
  expect(stored.get('lang')).toBe('zh')
  expect(await run('')).toMatchObject({ text: 'Usage gauge language: English.' })
  expect(await run('klingon')).toMatchObject({ text: 'Unknown language "klingon". Use en, zh or auto.' })
  expect(await run('auto')).toMatchObject({ text: 'Usage gauge language: English (auto).' })
  expect(stored.has('lang')).toBe(false)
})

test('colour thresholds follow the settings', async () => {
  const c = readConfig({ speedWarn: 30, speedCritical: 10, costWarn: 5, costCritical: 20 })
  expect([40, 30, 29, 9].map(n => speedColor(n, c))).toEqual(['success', 'success', 'warning', 'error'])
  expect([1, 5, 20].map(n => usdColor(n, c))).toEqual(['success', 'warning', 'error'])
  expect([0.49, 0.5, 2].map(n => usdColor(n, DEFAULTS))).toEqual(['success', 'warning', 'error'])
})

test("a limit's bar sets its use against an even one", async () => {
  // Used u, over o, spare s, empty -.
  const sign = { used: 'u', over: 'o', spare: 's', empty: '-' }
  const draw = (used: number, even?: number, width = 5) =>
    barPieces(used, width, 'block', even).map(x => sign[x.kind].repeat([...x.text].length)).join('')
  expect(draw(3, 60)).toBe('sss--') // slower than even
  expect(draw(13, 46)).toBe('us---')
  expect(draw(83, 58)).toBe('uuuo-') // faster
  expect(draw(89.5, 88)).toBe('uuuu-') // about even
  expect(draw(74, 88)).toBe('uuuus') // the same cell, but clearly slower
  expect(draw(88, 74)).toBe('uuuo-') // and faster
  expect([draw(0, 0), draw(100, 100), draw(100, 60)]).toEqual(['-----', 'uuuuu', 'uuuoo'])
  expect([draw(42), draw(42, 50, 0)]).toEqual(['uu---', '']) // no pace known, as for the context; no bar
})

test('the even pace of a window: how much of it has gone by', async () => {
  const at = Date.parse('2026-12-30T12:00:00Z')
  const inHours = (h: number) => new Date(at + h * 3_600_000).toISOString()
  expect(evenPercent({ kind: 'five_hour', percent: 1, resetsAt: inHours(2) }, at)).toBe(60)
  expect(evenPercent({ kind: 'seven_day', percent: 1, resetsAt: inHours(20) }, at)).toBe(88)
  // Not without a reset to come, nor for a window of unknown length.
  expect(evenPercent({ kind: 'five_hour', percent: 1 }, at)).toBeUndefined()
  expect(evenPercent({ kind: 'five_hour', percent: 1, resetsAt: inHours(-1) }, at)).toBeUndefined()
  expect(evenPercent({ kind: 'spend_limit', percent: 1, resetsAt: inHours(2) }, at)).toBeUndefined()
})
