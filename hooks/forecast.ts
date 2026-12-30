import type { Limit, Pace } from '../types'

/** How long each window runs, from its start to its reset. */
export function windowMs(kind: string): number | undefined {
  if (kind === 'five_hour') return 5 * 3_600_000
  if (kind === 'seven_day' || kind.startsWith('model:')) return 7 * 86_400_000
  return undefined
}

/** Where a limit would be if used evenly: the part of its window gone by, as a percent. */
export function evenPercent(l: Limit, now: number): number | undefined {
  const reset = l.resetsAt ? Date.parse(l.resetsAt) : NaN
  const length = windowMs(l.kind)
  if (!Number.isFinite(reset) || length === undefined || reset <= now || reset - now > length) return undefined
  return Math.round((1 - (reset - now) / length) * 100)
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
