import type { Snapshot, Speed, Why } from '../types'
import type { Config } from './config'
import { STRINGS, type Lang } from './i18n'

/** One run of text: plain, dim, or in a theme colour. */
export type Seg = {
  text: string
  color?: 'success' | 'warning' | 'error' | 'inactive' | 'claude' | 'merged' | 'suggestion' | 'ide'
  dim?: true
}

/** Between gauges on the limits line, and between parts of the other lines. */
export const GAP = '   '
export const SEP = ' · '

/** Cells a string takes in a terminal: wide (CJK, fullwidth, emoji) characters take two. */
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
      (c >= 0xffe0 && c <= 0xffe6) ||
      (c >= 0x1f300 && c <= 0x1faff)
    n += isWide ? 2 : 1
  }
  return n
}

/** `text` in at most `most` cells, "…" where it was cut. */
export function cut(text: string, most: number): string {
  if (cells(text) <= most) return text
  let kept = ''
  for (const ch of text) {
    if (cells(kept + ch) >= most) break
    kept += ch
  }
  return `${kept.trimEnd()}…`
}

/** Rows as columns; those in `right` are set right. */
export function table(rows: readonly (readonly string[])[], right: readonly number[] = []): string[] {
  const widths = (rows[0] ?? []).map((_, i) => Math.max(...rows.map(r => cells(r[i] ?? ''))))
  return rows.map(r =>
    r
      .map((text, i) => {
        const space = ' '.repeat((widths[i] ?? 0) - cells(text))
        return right.includes(i) ? space + text : text + space
      })
      .join('  ')
      .trimEnd(),
  )
}

/** "68k", "1.2k", "950", "1.2M". */
export function tokens(n: number): string {
  const a = Math.abs(n)
  if (a >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`
  if (a >= 10_000) return `${Math.round(n / 1000)}k`
  if (a >= 1000) return `${(n / 1000).toFixed(1)}k`
  return String(Math.round(n))
}

/** A change in tokens: "+19k", "-3.2k". */
export const signed = (n: number): string => `${n >= 0 ? '+' : '-'}${tokens(Math.abs(n))}`

/** A turn's cost: cents, or under a cent. */
export function usdText(usd: number): string {
  return usd < 0.005 ? '<$0.01' : `$${usd.toFixed(2)}`
}

/** A turn's cost as a colour: yellow from `costWarn` dollars, red from `costCritical`. */
export function usdColor(usd: number, c: Pick<Config, 'costWarn' | 'costCritical'>): 'success' | 'warning' | 'error' {
  return usd >= c.costCritical ? 'error' : usd >= c.costWarn ? 'warning' : 'success'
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

/** The session's cost so far; "?" when a model's price is not known. */
export function costText(s: Pick<Snapshot, 'usd' | 'hasUnknownPrice'>): string {
  return `~$${(s.usd ?? 0).toFixed(2)}${s.hasUnknownPrice ? '?' : ''}`
}
