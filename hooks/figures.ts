import type { SessionMeasureInput } from 'claude-code'

import type { Account, Limit, Snapshot } from '../types'
import type { Config } from './config'
import { span, STRINGS, type Lang } from './i18n'

export type Usage = Omit<SessionMeasureInput, 'changed'>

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

/**
 * Every limit to show: the engine's windows (or the account's until the engine
 * reports any), then the subscription's per-model weekly limits.
 */
export function allLimits(s: Snapshot, a: Account | null | undefined): Limit[] {
  const windows = s.limits.length > 0 ? s.limits : (a?.windows ?? [])
  return [...windows, ...(a?.models ?? [])]
}

export type Level = 'ok' | 'warn' | 'critical'

export function level(percent: number, warn: number, critical: number): Level {
  return percent >= critical ? 'critical' : percent >= warn ? 'warn' : 'ok'
}

/** Cache reads over all input tokens, as a whole percentage; undefined with no input. */
export function hitRate(t: { fresh: number; cacheRead: number; cacheWrite: number }): number | undefined {
  const all = t.fresh + t.cacheRead + t.cacheWrite
  return all > 0 ? Math.round((t.cacheRead / all) * 100) : undefined
}

/** A limit's name, spelled out in the session's language. */
export function nameOf(l: Pick<Limit, 'kind' | 'label'>, lang: Lang): string {
  const t = STRINGS[lang]
  if (l.kind.startsWith('model:')) return t.modelWeekly(l.label ?? l.kind.slice(6))
  if (l.kind === 'five_hour' || l.kind === 'seven_day' || l.kind === 'spend_limit') return t[l.kind]
  return l.label ?? l.kind
}

/** The time until a limit's reset; undefined when unknown or past. */
export const resetSpan = (l: Limit, now: number, lang: Lang): string | undefined => {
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
