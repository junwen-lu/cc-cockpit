import type { Account, Activity, Pace, Peer, Repo, Snapshot, Turn, View } from '../types'
import type { BarStyle, Config } from './config'
import { allLimits, hitRate, level, nameOf, resetSpan, type Level } from './figures'
import { evenPercent, runsOutIn } from './forecast'
import { elapsed, span, spent, STRINGS, type Lang } from './i18n'
import { cells, costText, cut, GAP, modelSegs, SEP, signed, tokens, type Seg } from './text'

type Glyphs = { full: string; spare: string; empty: string }

// As plain text; on screen the colours tell the cells apart.
const GLYPHS: Record<BarStyle, Glyphs> = {
  block: { full: '█', spare: '▒', empty: '░' },
  line: { full: '━', spare: '━', empty: '━' },
  dots: { full: '●', spare: '○', empty: '○' },
  shade: { full: '▰', spare: '▱', empty: '▱' },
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

export const VIEWS: readonly View[] = ['full', 'limits', 'off']

/** The view after `current`, or the one `arg` names. */
export function nextView(current: View, arg: string): View | undefined {
  const want = arg.trim().toLowerCase()
  if (want === '') return VIEWS[(VIEWS.indexOf(current) + 1) % VIEWS.length]
  return VIEWS.find(v => v === want)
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

/**
 * A part of a line; the highest `rank` goes first when space runs short, one with a `short`
 * form to that first. `to` is the session a press on it leads to, where there is one.
 */
export type Part = { segs: Seg[]; rank: number; short?: Seg[]; to?: string }

/** How much of each gauge the limits line has room for. */
export type Fit = { isShort: boolean; notes: 'all' | 'forecast' | 'none'; bar: number }

/**
 * What draws under the prompt, a line each: the repository, the context window, the
 * limits, the session (its cache, its last turn) and the other sessions. An empty line
 * is left out. Each line is cut to fit the width, never wrapped.
 */
export type Layout = {
  context?: Item
  contextInfo: Part[]
  ctxBar: number
  limits: Item[]
  fit: Fit
  other: Part[]
  repo: Part[]
  peers: Part[]
  style: BarStyle
}

export const COLOR: Record<Level, 'success' | 'warning' | 'error'> = { ok: 'success', warn: 'warning', critical: 'error' }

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

/** Parts with the highest ranks shortened or dropped until `head` and the rest fit in `room` cells. */
function keepFitting(parts: readonly Part[], room: number, head: string): Part[] {
  const kept = [...parts]
  const width = () => cells([head, partsText(kept)].filter(Boolean).join(SEP))
  while (kept.length > 0 && width() > room) {
    const worst = kept.reduce((w, p, i) => (p.rank > (kept[w]?.rank ?? -1) ? i : w), 0)
    const { short, ...rest } = kept[worst]!
    if (short) kept[worst] = { ...rest, segs: short }
    else kept.splice(worst, 1)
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
  out.repo = keepFitting(l.repo, room, '')
  out.peers = keepFitting(l.peers, room, '')
  return out
}

export function showsCost(s: Snapshot, c: Config, a?: Account | null): boolean {
  if (s.usd === undefined || c.showCost === 'never') return false
  // Nothing spent: a figure would only flash by. Limits, the account's until Claude Code
  // reports its own, are a subscription's.
  return c.showCost === 'always' || (allLimits(s, a).length === 0 && s.usd > 0)
}

const hitColor = (pct: number): Seg['color'] => (pct >= 80 ? 'success' : pct >= 50 ? 'warning' : 'error')

const BRANCH_CELLS = 40

/** The repository's line: name and branch, then what is there only when it is: conflicts, changes, commits to push. */
function repoParts(r: Repo, lang: Lang): Part[] {
  const t = STRINGS[lang]
  const branch = r.branch ?? t.detached(r.revision?.slice(0, 7) ?? '')
  const parts: Part[] = [
    { segs: [{ text: `${t.repo} ${r.name}`, dim: true }], rank: 2 },
    { segs: [{ text: cut(branch, BRANCH_CELLS), color: r.branch ? undefined : 'warning' }], rank: 0 },
  ]
  if (r.isWorktree) parts.push({ segs: [{ text: t.worktree, dim: true }], rank: 5 })
  if (r.conflicts > 0) parts.push({ segs: [{ text: t.conflicts(r.conflicts), color: 'error' }], rank: 1 })
  if (r.changed > 0) {
    const segs: Seg[] = [{ text: t.changed(r.changed), dim: true }]
    if (r.added > 0) segs.push({ text: ` +${r.added}`, color: 'success' })
    if (r.removed > 0) segs.push({ text: ` -${r.removed}`, color: 'error' })
    parts.push({ segs, rank: 4 })
  }
  if (r.unpushed > 0) parts.push({ segs: [{ text: t.unpushed(r.unpushed), dim: true }], rank: 3 })
  return parts
}

const NAME_CELLS = 24
const NAMES_SHOWN = 2

/**
 * The other sessions' line: how many wait for their user, and which, then how many work or
 * are done. Each part leads to the first of its sessions that has a terminal.
 */
function peerParts(peers: readonly Peer[], lang: Lang): Part[] {
  const t = STRINGS[lang].peers
  const parts: Part[] = []
  const add = (doing: Peer['doing'], segs: Seg[], rank: number, short?: Seg[]) => {
    const label: Seg[] = parts.length === 0 ? [{ text: `${t.label} `, dim: true }] : []
    const to = peers.find(p => p.doing === doing && p.pid !== undefined)?.id
    parts.push({ segs: [...label, ...segs], rank, ...(short && { short: [...label, ...short] }), ...(to !== undefined && { to }) })
  }
  const waiting = peers.filter(p => p.doing === 'waiting')
  if (waiting.length > 0) {
    const names = waiting.slice(0, NAMES_SHOWN).map(p => cut(p.name, NAME_CELLS))
    const who = t.who(waiting.length > NAMES_SHOWN ? [...names, '…'] : names)
    const reason = waiting.length === 1 ? (t.reasons[waiting[0]?.waitingFor ?? ''] ?? '') : ''
    const count = t.waiting(waiting.length)
    add('waiting', [{ text: count + who + reason, color: 'warning' }], 0, [{ text: count, color: 'warning' }])
  }
  const busy = peers.filter(p => p.doing === 'busy').length
  if (busy > 0) add('busy', [{ text: t.busy(busy), dim: true }], 1)
  const idle = peers.filter(p => p.doing === 'idle').length
  if (idle > 0) add('idle', [{ text: t.idle(idle), dim: true }], 2)
  return parts
}

/**
 * The context line holds the window's gauge, tokens used, the distance to
 * auto-compaction, compactions, what the last turn added and the model; the
 * limits line every limit, with a reset time only on one that needs attention
 * or will run out first; the next line the session, the cache and the last
 * turn. Above them, in a repository, its branch and changes; below them, when there are
 * any, the other sessions. `columns` cuts each line to fit (see `fit`).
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
    repo: [],
    peers: [],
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
      other.push({ segs: [{ text: `${t.session} ${age < 60_000 ? t.justStarted : elapsed(age, c.lang)}`, dim: true }], rank: 3 })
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
      if (showsCost(s, c, a)) other.push({ segs: [{ text: costText(s), dim: true }], rank: 2 })
    }
    if (c.showLastTurn && turn) other.push({ segs: [{ text: `${t.lastTurn} ${spent(turn.durationMs, c.lang)}`, dim: true }], rank: 6 })
  }
  if (view === 'full' && c.showRepo && act?.repo) out.repo = repoParts(act.repo, c.lang)
  if (view === 'full' && c.showOtherSessions && act?.peers) out.peers = peerParts(act.peers, c.lang)
  // The prompt's footer is indented, and a line that fills the row may wrap:
  // keep four cells back from the terminal's width.
  return fit(out, columns - 4)
}

/** The layout as plain lines, for tests and the details command. */
export function layoutText(l: Layout): string[] {
  const lines: string[] = []
  if (l.repo.length > 0) lines.push(partsText(l.repo))
  if (l.context) {
    const head = gaugeText(l.context, { isShort: false, notes: 'all', bar: l.ctxBar }, l.style)
    lines.push([head, partsText(l.contextInfo)].filter(Boolean).join(SEP))
  }
  if (l.limits.length > 0) lines.push(l.limits.map(x => gaugeText(x, l.fit, l.style)).join(GAP))
  if (l.other.length > 0) lines.push(partsText(l.other))
  if (l.peers.length > 0) lines.push(partsText(l.peers))
  return lines
}
