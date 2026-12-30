import type { EngineInterface } from 'claude-code'

import { addBags, addToDay, dayIn, dayOf, HISTORY_DAYS, isEmpty, keyOf, readDay, type Bag, type Day } from './history'
import { modelId } from './model'
import { cfg } from './state'
import type { RequestUsage } from './why'

// The usage history: what is not stored yet, the session's cost when last read, and the
// model that answered last, which has the cost no request accounts for.
let unkept: Bag = {}
let seenUsd: number | undefined
let isCounting = false
let lastModel: string | undefined

/**
 * Adds what the session's cost grew by since the last reading to `usage`'s model. Read
 * after every request, so each model gets its own requests' cost.
 */
export async function countSpent($: EngineInterface, usage?: RequestUsage | null): Promise<void> {
  if (!cfg.history) return
  const usd = (await $.session.usage()).cost?.usd
  const grown = usd !== undefined && seenUsd !== undefined ? Math.max(0, usd - seenUsd) : 0
  // Never back: two readings can cross. A new conversation starts over at `turn.start`.
  if (usd !== undefined) seenUsd = Math.max(usd, seenUsd ?? 0)
  if (usage) {
    lastModel = usage.model
    isCounting = true
  }
  const model = lastModel ?? modelId
  if (!model || (!usage && grown === 0)) return
  const cacheWrite = usage?.cache_creation_input_tokens || 0
  const spent = {
    usd: grown,
    input: (usage?.input_tokens || 0) + cacheWrite,
    output: usage?.output_tokens || 0,
    cacheRead: usage?.cache_read_input_tokens || 0,
    cacheWrite,
  }
  unkept = addBags(unkept, { [model]: spent })
}

/** Stores what was spent since the last time. Other sessions write the same day: add to what is there. */
export async function keepHistory($: EngineInterface): Promise<void> {
  if (!cfg.history) return
  await countSpent($)
  if (isEmpty(unkept)) return
  const bag = unkept
  unkept = {}
  try {
    // A worktree counts as its repository.
    const repo = await $.session.repo().catch(() => null)
    const project = repo?.root ?? (await $.session.root())
    const now = await $.clock.now()
    const key = keyOf(dayOf(now))
    for (let tries = 0; tries < 10; tries++) {
      const { value, version } = await $.store.get(key, { isVersioned: true })
      const { isSet } = await $.store.set(key, addToDay(readDay(value), project, bag), { ifVersion: version })
      if (!isSet) continue
      if (version === 0) await dropOldDays($, now).catch(() => undefined)
      return
    }
    throw new Error('the store stayed busy')
  } catch {
    // Kept for the next time.
    unkept = addBags(bag, unkept)
  }
}

async function dropOldDays($: EngineInterface, now: number): Promise<void> {
  const oldest = dayOf(now, HISTORY_DAYS - 1)
  for (const key of await $.store.keys()) {
    const day = dayIn(key)
    if (day !== undefined && day < oldest) await $.store.delete(key)
  }
}

/** At a session's start: what it has cost so far is not today's. */
export function openLedger(usd: number | undefined): void {
  seenUsd = usd
}

/** At a session's end: after /clear or a resume the process goes on with another session's cost. */
export function closeLedger(): void {
  seenUsd = undefined
  isCounting = false
}

/** At a turn's start: a resumed session's cost may only be read by now, and a cleared one starts over. */
export function startSpending(usd: number | undefined): void {
  if (!isCounting || seenUsd === undefined || (usd !== undefined && usd < seenUsd)) seenUsd = usd
}

/** The days kept, from `oldest` on, and the first there is. */
export async function readHistory($: EngineInterface, oldest: string): Promise<{ days: Map<string, Day>; since: string | undefined }> {
  const known = (await $.store.keys()).flatMap(key => dayIn(key) ?? []).sort()
  const days = new Map<string, Day>()
  for (const day of known) if (day >= oldest) days.set(day, readDay(await $.store.get(keyOf(day))))
  return { days, since: known[0] }
}

export async function clearHistory($: EngineInterface): Promise<void> {
  await countSpent($).catch(() => undefined)
  unkept = {}
  for (const key of await $.store.keys()) if (dayIn(key) !== undefined) await $.store.delete(key)
}
