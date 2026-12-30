import type { PluginOptions, SessionMeasureInput } from 'claude-code'

import type { Account, Activity, Limit, Pace, Snapshot, Speed, Turn, View, Why } from '../types'
import { isLang, spent, span, STRINGS, type Lang } from './i18n'

export type Usage = Omit<SessionMeasureInput, 'changed'>

export type Config = {
  limitWarn: number
  limitCritical: number
  contextWarn: number
  modelLimits: boolean
  cacheWarnSeconds: number
  toasts: boolean
  showCost: 'auto' | 'always' | 'never'
  barWidth: number
  barStyle: BarStyle
  paceMark: boolean
  refreshSeconds: number
  showSession: boolean
  showLastTurn: boolean
  turnFooter: boolean
  replySpeed: boolean
  speedWarn: number
  speedCritical: number
  costWarn: number
  costCritical: number
  costReason: boolean
  /** Keep each day's cost and tokens, for /gauge-history. */
  history: boolean
  resetNotify: boolean
  language: 'auto' | Lang
  lang: Lang
}

export const DEFAULTS: Config = {
  limitWarn: 80,
  limitCritical: 95,
  contextWarn: 85,
  modelLimits: true,
  cacheWarnSeconds: 60,
  toasts: true,
  showCost: 'auto',
  barWidth: 8,
  barStyle: 'block',
  paceMark: true,
  refreshSeconds: 30,
  showSession: true,
  showLastTurn: true,
  turnFooter: true,
  replySpeed: true,
  speedWarn: 50,
  speedCritical: 20,
  costWarn: 0.5,
  costCritical: 2,
  costReason: true,
  history: true,
  resetNotify: true,
  language: 'auto',
  lang: 'en',
}

function num(v: unknown, fallback: number, min: number, max: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback
}

export function readConfig(o: PluginOptions): Config {
  const cost = o.showCost
  return {
    limitWarn: num(o.limitWarn, DEFAULTS.limitWarn, 1, 100),
    limitCritical: num(o.limitCritical, DEFAULTS.limitCritical, 1, 100),
    contextWarn: num(o.contextWarn, DEFAULTS.contextWarn, 1, 100),
    modelLimits: typeof o.modelLimits === 'boolean' ? o.modelLimits : DEFAULTS.modelLimits,
    cacheWarnSeconds: num(o.cacheWarnSeconds, DEFAULTS.cacheWarnSeconds, 0, 3600),
    toasts: typeof o.toasts === 'boolean' ? o.toasts : DEFAULTS.toasts,
    showCost: cost === 'always' || cost === 'never' ? cost : 'auto',
    paceMark: typeof o.paceMark === 'boolean' ? o.paceMark : DEFAULTS.paceMark,
    barWidth: Math.round(num(o.barWidth, DEFAULTS.barWidth, 0, 40)),
    barStyle: BAR_STYLES.find(x => x === o.barStyle) ?? DEFAULTS.barStyle,
    refreshSeconds: num(o.refreshSeconds, DEFAULTS.refreshSeconds, 5, 600),
    showSession: typeof o.showSession === 'boolean' ? o.showSession : DEFAULTS.showSession,
    showLastTurn: typeof o.showLastTurn === 'boolean' ? o.showLastTurn : DEFAULTS.showLastTurn,
    turnFooter: typeof o.turnFooter === 'boolean' ? o.turnFooter : DEFAULTS.turnFooter,
    replySpeed: typeof o.replySpeed === 'boolean' ? o.replySpeed : DEFAULTS.replySpeed,
    speedWarn: num(o.speedWarn, DEFAULTS.speedWarn, 0, 10_000),
    speedCritical: num(o.speedCritical, DEFAULTS.speedCritical, 0, 10_000),
    costWarn: num(o.costWarn, DEFAULTS.costWarn, 0, 10_000),
    costCritical: num(o.costCritical, DEFAULTS.costCritical, 0, 10_000),
    costReason: typeof o.costReason === 'boolean' ? o.costReason : DEFAULTS.costReason,
    history: typeof o.history === 'boolean' ? o.history : DEFAULTS.history,
    resetNotify: typeof o.resetNotify === 'boolean' ? o.resetNotify : DEFAULTS.resetNotify,
    language: isLang(o.language) ? o.language : 'auto',
    lang: isLang(o.language) ? o.language : DEFAULTS.lang,
  }
}

/**
 * The figures to draw. `window`, when given and smaller than the model's, is the
 * compaction window /context measures against, and the percent follows it.
 */
export function snapshot(u: Usage, at: number, startedAt: number, window?: number): Snapshot {
  const w = window !== undefined && window > 0 && window < u.context.window ? window : u.context.window
  const used = u.context.tokens
  return {
    at,
    startedAt,
    ctx: used !== undefined && w !== u.context.window ? Math.round((used / w) * 100) : u.context.percent,
    ctxTokens: used,
    ctxWindow: w,
    limits: u.rateLimits.map(l => ({ kind: l.kind, percent: l.percentUsed, resetsAt: l.resetsAt })),
    cache: u.promptCache && {
      isWarm: u.promptCache.isWarm,
      expiresAt: u.promptCache.expiresAt,
      ttl: u.promptCache.ttl,
    },
    usd: u.cost?.usd,
    hasUnknownPrice: u.cost?.hasUnknownPrice,
  }
}

const LABEL: Record<string, string> = { five_hour: '5h', seven_day: '7d', spend_limit: 'spend' }
export const label = (l: Pick<Limit, 'kind' | 'label'>): string => l.label ?? LABEL[l.kind] ?? l.kind

/**
 * Every limit to show: the engine's windows (or the account's until the engine
 * reports any), then the subscription's per-model weekly limits.
 */
export function allLimits(s: Snapshot, a: Account | null | undefined): Limit[] {
  const windows = s.limits.length > 0 ? s.limits : (a?.windows ?? [])
  return [...windows, ...(a?.models ?? [])]
}

/** "3d4h", "2h05m", "12m", "45s"; undefined when unknown or past. */
export function duration(ms: number | undefined): string | undefined {
  if (ms === undefined || !Number.isFinite(ms) || ms <= 0) return undefined
  if (ms < 60_000) return `${Math.ceil(ms / 1000)}s`
  const min = Math.ceil(ms / 60_000)
  const d = Math.floor(min / 1440)
  const h = Math.floor((min % 1440) / 60)
  const m = min % 60
  if (d > 0) return `${d}d${h}h`
  if (h > 0) return `${h}h${String(m).padStart(2, '0')}m`
  return `${m}m`
}

export const untilReset = (l: Limit, now: number): string | undefined =>
  duration(l.resetsAt ? Date.parse(l.resetsAt) - now : undefined)

export type Level = 'ok' | 'warn' | 'critical'

export function level(percent: number, warn: number, critical: number): Level {
  return percent >= critical ? 'critical' : percent >= warn ? 'warn' : 'ok'
}

export const BAR_STYLES = ['block', 'line', 'dots', 'shade'] as const
export type BarStyle = (typeof BAR_STYLES)[number]

type Glyphs = { full: string; spare: string; empty: string }

// As plain text; on screen the colours tell the cells apart.
const GLYPHS: Record<BarStyle, Glyphs> = {
  block: { full: '█', spare: '▒', empty: '░' },
  line: { full: '━', spare: '━', empty: '━' },
  dots: { full: '●', spare: '○', empty: '○' },
  shade: { full: '▰', spare: '▱', empty: '▱' },
}

/** Where a limit would be if used evenly: the part of its window gone by, as a percent. */
export function evenPercent(l: Limit, now: number): number | undefined {
  const reset = l.resetsAt ? Date.parse(l.resetsAt) : NaN
  const length = windowMs(l.kind)
  if (!Number.isFinite(reset) || length === undefined || reset <= now || reset - now > length) return undefined
  return Math.round((1 - (reset - now) / length) * 100)
}

/** A run of a bar's cells: used, over (used past an even use), spare (an even use would have reached them) or empty. */
export type BarPiece = { text: string; kind: 'used' | 'over' | 'spare' | 'empty' }

/**
 * A bar's pieces in order, set against `even`, the percent an even use would be at by
 * now. Few cells round much away, so two that round to the same cell but differ by half
 * a cell or more are told apart; closer ones are on pace, and the bar is a plain one.
 */
export function barPieces(percent: number, width: number, style: BarStyle, even?: number): BarPiece[] {
  if (width <= 0) return []
  const { full, spare, empty } = GLYPHS[style]
  const clamp = (cells: number) => Math.min(width, Math.max(0, cells))
  const cellsOf = (p: number) => clamp(Math.round((p / 100) * width))
  const n = cellsOf(percent)
  let at = even === undefined ? n : cellsOf(even)
  if (even !== undefined && at === n && Math.abs(even - percent) >= 50 / width) at = clamp(at + Math.sign(even - percent))
  const pieces: BarPiece[] = [
    { text: full.repeat(Math.min(n, at)), kind: 'used' },
    { text: full.repeat(Math.max(0, n - at)), kind: 'over' },
    { text: spare.repeat(Math.max(0, at - n)), kind: 'spare' },
    { text: empty.repeat(width - Math.max(n, at)), kind: 'empty' },
  ]
  return pieces.filter(x => x.text)
}

/** A bar as plain text. */
export const barText = (percent: number, width: number, style: BarStyle, even?: number): string =>
  barPieces(percent, width, style, even).map(x => x.text).join('')

export function showsCost(s: Snapshot, c: Config): boolean {
  if (s.usd === undefined || c.showCost === 'never') return false
  // Nothing spent, or the limits not read yet: a figure would only flash by.
  return c.showCost === 'always' || (s.limits.length === 0 && s.usd > 0)
}

/** One gauge as drawn: label, optional bar, percent, level, trailing note. */
export type Gauge = { label: string; percent: number; level: Level; note?: string }

export function gauges(s: Snapshot, c: Config, a?: Account | null): Gauge[] {
  const out: Gauge[] = []
  if (s.ctx !== undefined) {
    out.push({ label: 'ctx', percent: s.ctx, level: level(s.ctx, c.contextWarn, 95) })
  }
  for (const l of allLimits(s, a)) {
    const left = untilReset(l, s.at)
    out.push({
      label: label(l),
      percent: l.percent,
      level: level(l.percent, c.limitWarn, c.limitCritical),
      note: left && `↻${left}`,
    })
  }
  return out
}

/** The cache segment's text: "● 47m" warm, "○ cold" cold. */
export function cacheText(s: Snapshot): string | undefined {
  if (!s.cache) return undefined
  const left = s.cache.isWarm ? duration((s.cache.expiresAt ?? 0) - s.at) : undefined
  return left ? `● ${left}` : '○ cold'
}

/** A turn's cost: cents, or under a cent. */
export function usdText(usd: number): string {
  return usd < 0.005 ? '<$0.01' : `$${usd.toFixed(2)}`
}

/** A turn's cost as a colour: yellow from `costWarn` dollars, red from `costCritical`. */
export function usdColor(usd: number, c: Pick<Config, 'costWarn' | 'costCritical'>): 'success' | 'warning' | 'error' {
  return usd >= c.costCritical ? 'error' : usd >= c.costWarn ? 'warning' : 'success'
}

/**
 * The only ended turn of exactly this length, for an end line no turn was
 * recorded with. None when two could be: a wrong figure is worse than none.
 */
export function onlyOfLength<T extends { durationMs: number }>(list: readonly T[], ms: number): T | undefined {
  const same = list.filter(x => x.durationMs === ms)
  return same.length === 1 ? same[0] : undefined
}

export function costText(s: Snapshot): string {
  return `~$${(s.usd ?? 0).toFixed(2)}${s.hasUnknownPrice ? '?' : ''}`
}


function clock(iso: string, days: readonly string[]): string {
  const d = new Date(iso)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${days[d.getDay()]} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

const k = (n: number): string => (n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n))

/** "68k", "1.2k", "950", "1.2M". */
export function tokens(n: number): string {
  const a = Math.abs(n)
  if (a >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`
  if (a >= 10_000) return `${Math.round(n / 1000)}k`
  if (a >= 1000) return `${(n / 1000).toFixed(1)}k`
  return String(Math.round(n))
}

/** A turn's length: "45s", "1m12s", then as `duration`. */
export function elapsed(ms: number): string {
  const sec = Math.round(ms / 1000)
  if (sec < 60) return `${sec}s`
  if (sec < 3600) return `${Math.floor(sec / 60)}m${String(sec % 60).padStart(2, '0')}s`
  return duration(ms) ?? `${sec}s`
}

const signed = (n: number, unit = ''): string => `${n >= 0 ? '+' : '-'}${unit}${unit ? Math.abs(n).toFixed(2) : tokens(Math.abs(n))}`
const points = (n: number): string => `${n >= 0 ? '+' : '-'}${Math.round(Math.abs(n) * 10) / 10}%`

/** Cache reads over all input tokens, as a whole percentage; undefined with no input. */
export function hitRate(t: { fresh: number; cacheRead: number; cacheWrite: number }): number | undefined {
  const all = t.fresh + t.cacheRead + t.cacheWrite
  return all > 0 ? Math.round((t.cacheRead / all) * 100) : undefined
}

const hitColor = (pct: number): Seg['color'] => (pct >= 80 ? 'success' : pct >= 50 ? 'warning' : 'error')

export const VIEWS: readonly View[] = ['full', 'limits', 'off']

/** The view after `current`, or the one `arg` names. */
export function nextView(current: View, arg: string): View | undefined {
  const want = arg.trim().toLowerCase()
  if (want === '') return VIEWS[(VIEWS.indexOf(current) + 1) % VIEWS.length]
  return VIEWS.find(v => v === want)
}


/** A limit's or the context's name, spelled out in the session's language. */
export function nameOf(l: Pick<Limit, 'kind' | 'label'> | 'ctx', lang: Lang): string {
  const t = STRINGS[lang]
  if (l === 'ctx') return t.context
  if (l.kind.startsWith('model:')) return t.modelWeekly(l.label ?? l.kind.slice(6))
  if (l.kind === 'five_hour' || l.kind === 'seven_day' || l.kind === 'spend_limit') return t[l.kind]
  return l.label ?? l.kind
}

const resetSpan = (l: Limit, now: number, lang: Lang): string | undefined => {
  const ms = l.resetsAt ? Date.parse(l.resetsAt) - now : NaN
  return Number.isFinite(ms) && ms > 0 ? span(ms, lang) : undefined
}

/** Warnings newly due: highest threshold per window, and a full context. */
export function crossings(s: Snapshot, c: Config, a?: Account | null): { key: string; text: string }[] {
  const t = STRINGS[c.lang]
  const out: { key: string; text: string }[] = []
  for (const l of allLimits(s, a)) {
    const passed = [c.limitWarn, c.limitCritical].filter(x => l.percent >= x).at(-1)
    if (passed === undefined) continue
    out.push({
      key: `${l.kind}:${l.resetsAt ?? ''}:${passed}`,
      text: t.limitWarn(nameOf(l, c.lang), l.percent, resetSpan(l, s.at, c.lang) ?? ''),
    })
  }
  if (s.ctx !== undefined && s.ctx >= c.contextWarn) {
    out.push({ key: `ctx:${s.ctx >= 95 ? 95 : c.contextWarn}`, text: t.ctxWarn(s.ctx) })
  }
  return out
}

/** One run of text: plain, dim, or in a theme colour. */
export type Seg = {
  text: string
  color?: 'success' | 'warning' | 'error' | 'inactive' | 'claude' | 'merged' | 'suggestion' | 'ide'
  dim?: true
}

/** Why a turn cost what it did, in words, to follow the cost. */
export function whyText(w: Why, lang: Lang): string {
  const t = STRINGS[lang].why
  const text =
    w.kind === 'agents' ? t.agents(w.percent)
    : w.kind === 'cache' ? t.cache[w.cause](tokens(w.tokens))
    : w.kind === 'context' ? t.context(w.requests, tokens(w.tokens))
    : w.kind === 'input' ? t.input(tokens(w.tokens))
    : t.output
  return t.open + text + t.close
}

/** Output speed as a colour: yellow under `speedWarn` tokens a second, red under `speedCritical`. */
export function speedColor(tps: number, c: Pick<Config, 'speedWarn' | 'speedCritical'>): 'success' | 'warning' | 'error' {
  return tps < c.speedCritical ? 'error' : tps < c.speedWarn ? 'warning' : 'success'
}

/** A speed as drawn: in its colour, or grey when too short to judge by. */
export const speedSeg = (x: Speed, c: Pick<Config, 'speedWarn' | 'speedCritical'>): Seg =>
  x.isShort ? { text: `${x.tps} tok/s`, dim: true } : { text: `${x.tps} tok/s`, color: speedColor(x.tps, c) }

/**
 * A model id Claude Code has no label for, as it labels the others: "claude-opus-5-6"
 * is "Opus 5.6", and so are Bedrock's and Vertex's names for it
 * ("us.anthropic.claude-opus-5-6-v1:0", "claude-opus-5-6@20261001"). Any other id is
 * left as it is.
 */
export function modelName(model: string): string {
  const m = /^(?:[a-z]+\.)?(?:anthropic\.)?claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?(?:[-@]\d{8})?(?:-v\d+(?::\d+)?)?(?:\[1m\])?$/.exec(model)
  if (!m?.[1]) return model
  return `${m[1][0]?.toUpperCase()}${m[1].slice(1)} ${m[2]}${m[3] ? `.${m[3]}` : ''}`
}

/** Each model family in a colour of its own; one not named here draws grey. */
const MODEL_COLOR: Record<string, Seg['color']> = { opus: 'claude', fable: 'merged', sonnet: 'suggestion', haiku: 'ide' }

/**
 * The model, in its family's colour, and the effort it runs at, or UltraCode when
 * that is on: yellow at xhigh, max and UltraCode, which cost the most.
 */
export function modelSegs(id: string, effort: string | undefined, ultracode: boolean | undefined, lang: Lang): Seg[] {
  const model = modelName(id)
  const color = MODEL_COLOR[model.split(/[\s-]/)[0]?.toLowerCase() ?? '']
  const segs: Seg[] = [color ? { text: model, color } : { text: model, dim: true }]
  if (ultracode) segs.push({ text: ' (UltraCode)', color: 'warning' })
  else if (effort) {
    const text = ` (${STRINGS[lang].effort[effort] ?? effort})`
    segs.push(effort === 'xhigh' || effort === 'max' ? { text, color: 'warning' } : { text, dim: true })
  }
  return segs
}

/** One gauge: its name (full and short), the percent, notes when it needs them. */
export type Item = {
  name: string
  short: string
  percent: number
  level: Level
  note?: string
  forecast?: string
  isSoon?: boolean
  /** The percent an even use of the window would be at by now. */
  even?: number
}

/** A part of the context or the last line; the highest `rank` goes first when space runs short. */
export type Part = { segs: Seg[]; rank: number }

/** How much of each gauge the limits line has room for. */
export type Fit = { isShort: boolean; notes: 'all' | 'forecast' | 'none'; bar: number }

/**
 * What draws under the prompt, a line each: the context window, the limits,
 * and the rest (session, cache, last turn). An empty line is left out. Each
 * line is cut to fit the width, never wrapped.
 */
export type Layout = {
  context?: Item
  contextInfo: Part[]
  ctxBar: number
  limits: Item[]
  fit: Fit
  other: Part[]
  style: BarStyle
}

export const COLOR: Record<Level, 'success' | 'warning' | 'error'> = { ok: 'success', warn: 'warning', critical: 'error' }

/** Between gauges on the limits line, and between parts of the other lines. */
export const GAP = '   '
export const SEP = ' · '

/** Cells a string takes in a terminal: wide (CJK, fullwidth) characters take two. */
export function cells(text: string): number {
  let n = 0
  for (const ch of text) {
    const c = ch.codePointAt(0) ?? 0
    const isWide =
      (c >= 0x1100 && c <= 0x115f) ||
      (c >= 0x2e80 && c <= 0xa4cf) ||
      (c >= 0xac00 && c <= 0xd7a3) ||
      (c >= 0xf900 && c <= 0xfaff) ||
      (c >= 0xfe30 && c <= 0xfe4f) ||
      (c >= 0xff00 && c <= 0xff60) ||
      (c >= 0xffe0 && c <= 0xffe6)
    n += isWide ? 2 : 1
  }
  return n
}

/** The name a gauge shows under this fit. */
export const shownName = (x: Item, f: Pick<Fit, 'isShort'>): string => (f.isShort ? x.short : x.name)

/** The notes a gauge shows under this fit: a forecast outranks the reset time. */
export function shownNotes(x: Item, f: Pick<Fit, 'notes'>): { forecast?: string; note?: string } {
  if (f.notes === 'none') return {}
  if (f.notes === 'forecast') return x.forecast ? { forecast: x.forecast } : x.level === 'ok' ? {} : { note: x.note }
  return { forecast: x.forecast, note: x.note }
}

export function gaugeText(x: Item, f: Fit, style: BarStyle): string {
  const b = barText(x.percent, f.bar, style, x.even)
  const { forecast, note } = shownNotes(x, f)
  const notes = [forecast, note].filter(Boolean).join(SEP)
  return `${shownName(x, f)}${b && ` ${b}`} ${x.percent}%${notes ? ` ${notes}` : ''}`
}

const partsText = (parts: readonly Part[]): string => parts.map(p => p.segs.map(x => x.text).join('')).join(SEP)

/** Parts with the highest ranks dropped until `head` and the rest fit in `room` cells. */
function keepFitting(parts: readonly Part[], room: number, head: string): Part[] {
  const kept = [...parts]
  const width = () => cells([head, partsText(kept)].filter(Boolean).join(SEP))
  while (kept.length > 0 && width() > room) {
    const worst = kept.reduce((w, p, i) => (p.rank > (kept[w]?.rank ?? -1) ? i : w), 0)
    kept.splice(worst, 1)
  }
  return kept
}

/** Cut each line to `room` cells: drop the least of it first, so nothing wraps. */
export function fit(l: Layout, room: number): Layout {
  const out = { ...l }
  if (l.context) {
    const full: Fit = { isShort: false, notes: 'all', bar: l.ctxBar }
    out.contextInfo = keepFitting(l.contextInfo, room, gaugeText(l.context, full, l.style))
    if (cells(gaugeText(l.context, full, l.style)) > room) out.ctxBar = 0
  } else {
    out.contextInfo = keepFitting(l.contextInfo, room, '')
  }
  const fits = (f: Fit) => cells(l.limits.map(x => gaugeText(x, f, l.style)).join(GAP)) <= room
  const steps: Fit[] = [
    l.fit,
    { ...l.fit, isShort: true },
    { ...l.fit, isShort: true, notes: 'forecast' },
    { isShort: true, notes: 'forecast', bar: Math.min(l.fit.bar, 5) },
    { isShort: true, notes: 'forecast', bar: 0 },
    { isShort: true, notes: 'none', bar: 0 },
  ]
  out.fit = steps.find(fits) ?? (steps.at(-1) as Fit)
  out.other = keepFitting(l.other, room, '')
  return out
}

/**
 * The context line holds the window's gauge, tokens used, the distance to
 * auto-compaction, compactions, what the last turn added and the model; the
 * limits line every limit, with a reset time only on one that needs attention
 * or will run out first; the last line the session, the cache and the last
 * turn. `columns` cuts each line to fit (see `fit`).
 */
export function layout(
  s: Snapshot,
  c: Config,
  a: Account | null | undefined,
  act: Activity | null | undefined,
  turn: Turn | null | undefined,
  columns = 200,
  view: View = 'full',
  pace?: Pace | null,
): Layout {
  const t = STRINGS[c.lang]
  const out: Layout = {
    contextInfo: [],
    ctxBar: c.barWidth,
    limits: [],
    fit: { isShort: false, notes: 'all', bar: c.barWidth },
    other: [],
    style: c.barStyle,
  }
  if (view === 'off') return out

  for (const l of allLimits(s, a)) {
    const lv = level(l.percent, c.limitWarn, c.limitCritical)
    const runOut = pace ? runsOutIn(l, pace[l.kind], s.at) : undefined
    // A forecast or a near limit earns the reset time; a calm one shows neither.
    const reset = lv === 'ok' && runOut === undefined ? undefined : resetSpan(l, s.at, c.lang)
    const short =
      l.kind === 'five_hour' || l.kind === 'seven_day' || l.kind === 'spend_limit' ? t.short[l.kind] : (l.label ?? l.kind)
    out.limits.push({
      name: nameOf(l, c.lang),
      short,
      percent: l.percent,
      level: lv,
      note: reset && t.resetsIn(reset),
      forecast: runOut !== undefined ? t.runsOut(span(runOut, c.lang)) : undefined,
      isSoon: runOut !== undefined && runOut < 3_600_000,
      even: c.paceMark ? evenPercent(l, s.at) : undefined,
    })
  }

  if (view === 'full') {
    // Before the first response only an estimate says what the context holds.
    const isEstimate = s.ctxTokens === undefined && s.ctx === undefined && act?.estimate !== undefined
    const held = isEstimate ? act.estimate : s.ctxTokens
    const ctx = isEstimate && s.ctxWindow > 0 ? Math.min(100, Math.round(((held ?? 0) / s.ctxWindow) * 100)) : s.ctx
    if (ctx !== undefined) {
      out.context = { name: t.context, short: t.context, percent: ctx, level: level(ctx, c.contextWarn, 95) }
    }
    const info = out.contextInfo
    if (held !== undefined) {
      const text = t.ctxUsed(`${isEstimate ? '~' : ''}${tokens(held)}`, tokens(s.ctxWindow))
      info.push({ segs: [{ text, dim: true }], rank: 1 })
      if (act?.compactAt !== undefined) {
        const left = act.compactAt - held
        info.push({
          segs: [left > 0 ? { text: t.ctxCompact(tokens(left)), dim: true } : { text: t.ctxCompact('0'), color: 'warning' }],
          rank: left > 0 ? 3 : 0,
        })
      }
    }
    if (act?.compactions) {
      const isMany = act.compactions >= 3
      info.push({
        segs: [isMany ? { text: t.compactions(act.compactions), color: 'warning' } : { text: t.compactions(act.compactions), dim: true }],
        rank: isMany ? 2 : 4,
      })
    }
    if (c.showLastTurn && turn?.ctxDelta) info.push({ segs: [{ text: t.ctxGrew(signed(turn.ctxDelta)), dim: true }], rank: 5 })
    if (act?.model) info.push({ segs: modelSegs(act.model, act.effort, act.ultracode, c.lang), rank: 6 })

    const other = out.other
    if (c.showSession) {
      // Seconds would stand still between two refreshes.
      const age = s.at - s.startedAt
      other.push({ segs: [{ text: `${t.session} ${age < 60_000 ? t.justStarted : span(age, c.lang)}`, dim: true }], rank: 3 })
      if (act && act.turns > 0) other.push({ segs: [{ text: t.turns(act.turns), dim: true }], rank: 5 })
      if (act && act.agents > 0) other.push({ segs: [{ text: t.agents(act.agents), color: 'warning' }], rank: 1 })
      const hit = act ? hitRate(act.input) : undefined
      if (s.cache && !s.cache.isWarm) other.push({ segs: [{ text: t.cacheCold, color: 'warning' }], rank: 1 })
      else if (hit !== undefined) {
        const segs: Seg[] = [hit < 80 ? { text: t.cacheHit(hit), color: hitColor(hit) } : { text: t.cacheHit(hit), dim: true }]
        // How long the cache stays warm; yellow in the last five minutes, when a message keeps it.
        const left = s.cache?.expiresAt !== undefined ? s.cache.expiresAt - s.at : 0
        if (left > 0) {
          const text = t.cacheLeft(span(left, c.lang))
          segs.push(left <= 5 * 60_000 ? { text, color: 'warning' } : { text, dim: true })
        }
        other.push({ segs, rank: hit < 80 || (left > 0 && left <= 5 * 60_000) ? 1 : 4 })
      }
      if (showsCost(s, c)) other.push({ segs: [{ text: costText(s), dim: true }], rank: 2 })
    }
    if (c.showLastTurn && turn) other.push({ segs: [{ text: `${t.lastTurn} ${spent(turn.durationMs, c.lang)}`, dim: true }], rank: 6 })
  }
  // The prompt's footer is indented, and a line that fills the row may wrap:
  // keep four cells back from the terminal's width.
  return fit(out, columns - 4)
}

/** The layout as plain lines, for tests and the details command. */
export function layoutText(l: Layout): string[] {
  const lines: string[] = []
  if (l.context) {
    const head = gaugeText(l.context, { isShort: false, notes: 'all', bar: l.ctxBar }, l.style)
    lines.push([head, partsText(l.contextInfo)].filter(Boolean).join(SEP))
  }
  if (l.limits.length > 0) lines.push(l.limits.map(x => gaugeText(x, l.fit, l.style)).join(GAP))
  if (l.other.length > 0) lines.push(partsText(l.other))
  return lines
}

/** The /gauge report, as Markdown. */
export function details(
  s: Snapshot,
  c: Config,
  categories: readonly { name: string; tokens: number }[],
  missCauses: readonly string[] | undefined,
  a?: Account | null,
  act?: Activity | null,
  turn?: Turn | null,
): string {
  const D = STRINGS[c.lang].details
  const limits = allLimits(s, a)
  const lines: string[] = [D.title, '']
  const row = (name: string, text: string) => lines.push(`- **${name}**${D.colon}${text}`)
  if (act?.model) row(D.model, modelName(act.model))
  if (s.ctx !== undefined) {
    row(D.context, `${s.ctx}%${s.ctxTokens !== undefined ? `${D.comma}${D.tokensOf(tokens(s.ctxTokens), tokens(s.ctxWindow))}` : ''}`)
    for (const cat of categories.filter(x => x.tokens > 0)) lines.push(`  - ${cat.name}: ${tokens(cat.tokens)}`)
    if (act?.compactAt !== undefined && s.ctxTokens !== undefined) {
      const left = act.compactAt - s.ctxTokens
      row(D.compaction, D.compactAt(tokens(act.compactAt), left > 0 ? tokens(left) : undefined))
    }
  } else {
    row(D.context, D.noReading(tokens(s.ctxWindow)))
  }
  if (limits.length === 0) row(nameOf({ kind: 'five_hour' }, c.lang), D.noLimits)
  for (const l of limits) {
    const when = l.resetsAt ? D.resets(clock(l.resetsAt, D.days), resetSpan(l, s.at, c.lang)) : ''
    const even = evenPercent(l, s.at)
    row(nameOf(l, c.lang), `${D.used(l.percent)}${even === undefined ? '' : D.even(even)}${when}`)
  }
  if (s.cache) {
    const left = s.cache.isWarm && s.cache.expiresAt !== undefined ? s.cache.expiresAt - s.at : 0
    const state = left > 0 ? D.warm(span(left, c.lang)) : D.cold
    row(D.cache, `${state} (TTL ${s.cache.ttl})${missCauses?.length ? D.miss(missCauses.join(', ')) : ''}`)
  }
  const hit = act ? hitRate(act.input) : undefined
  if (act && hit !== undefined) {
    const i = act.input
    row(D.hit, D.hitLine(hit, tokens(i.cacheRead), tokens(i.cacheWrite), tokens(i.fresh)))
  }
  if (act && (act.turns > 0 || act.tools > 0)) row(D.session, D.sessionLine(act.turns, act.tools, act.agents))
  if (turn) {
    const t = turn.tokens
    const tok = t ? D.lastTok(tokens(t.input + t.cacheRead + t.cacheWrite), tokens(t.cacheRead), tokens(t.output)) : ''
    const ctx = turn.ctxDelta !== undefined ? D.lastCtx(signed(turn.ctxDelta)) : ''
    row(D.last, D.lastLine(spent(turn.durationMs, c.lang), turn.tools, ctx, tok))
  }
  if (s.usd !== undefined) row(D.cost, `${costText(s)}${s.limits.length > 0 ? D.costSub : D.costApi}`)
  return lines.join('\n')
}

/** How long each window runs, from its start to its reset. */
export function windowMs(kind: string): number | undefined {
  if (kind === 'five_hour') return 5 * 3_600_000
  if (kind === 'seven_day' || kind.startsWith('model:')) return 7 * 86_400_000
  return undefined
}

const PACE_KEEP_MS = 3 * 3_600_000
const PACE_RECENT_MS = 2 * 3_600_000

/** The readings with these limits added: a new window starts its own, old ones age out. */
export function record(pace: Pace, limits: readonly Limit[], now: number): Pace {
  const next: Pace = { ...pace }
  for (const l of limits) {
    const had = pace[l.kind]
    const points = had && had.resetsAt === l.resetsAt ? had.points.filter(([at]) => now - at <= PACE_KEEP_MS) : []
    const last = points.at(-1)
    if (!last || last[1] !== l.percent || now - last[0] >= 10 * 60_000) points.push([now, l.percent])
    next[l.kind] = { resetsAt: l.resetsAt, points: points.slice(-60) }
  }
  return next
}

/**
 * Milliseconds until the limit runs out at its pace, when that comes before
 * its reset; undefined otherwise. The pace is the last two hours' when they
 * hold enough (15 minutes and half a point), else the window's average so far.
 */
export function runsOutIn(l: Limit, readings: Pace[string] | undefined, now: number): number | undefined {
  const reset = l.resetsAt ? Date.parse(l.resetsAt) : NaN
  const length = windowMs(l.kind)
  if (!Number.isFinite(reset) || reset <= now || length === undefined || l.percent < 25) return undefined
  if (l.percent >= 100) return undefined
  let rate: number | undefined
  const recent = (readings && readings.resetsAt === l.resetsAt ? readings.points : []).filter(([at]) => now - at <= PACE_RECENT_MS)
  const first = recent[0]
  const last = recent.at(-1)
  if (first && last && last[0] - first[0] >= 15 * 60_000 && last[1] - first[1] >= 0.5) {
    rate = (last[1] - first[1]) / (last[0] - first[0])
  } else {
    const elapsed = now - (reset - length)
    if (elapsed >= 30 * 60_000) rate = l.percent / elapsed
  }
  if (!rate || rate <= 0) return undefined
  const left = (100 - l.percent) / rate
  return left < reset - now ? left : undefined
}
