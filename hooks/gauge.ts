import { atom, read, update } from 'claude-code'
import type { EngineInterface, SessionUsage, Timer } from 'claude-code'

import type { Pace, Snapshot } from '../types'
import { allLimits, crossings, nameOf, snapshot, type Usage } from './figures'
import { record } from './forecast'
import { STRINGS } from './i18n'
import { modelId, readModel, savedEffort, ultracodeOn } from './model'
import { cfg, readAccount, readActivity, readSnap, updateActivity, writeSnap } from './state'

/** Each limit's recent readings, for the forecast. */
const pace = atom({ plugin: 'cc-cockpit', key: 'pace' } as const, {}, { shape: 'pace-1' })
export async function readPace($: EngineInterface): Promise<Pace> {
  return read($, pace)
}

/** Warnings already shown, by key; seeded at the start so a reload or a resume does not repeat them. */
export const warned = new Set<string>()
// Reset reminders armed, by limit kind and reset time.
const armedResets = new Set<string>()
let cacheTimer: Timer | undefined
let cacheWarnedFor: number | undefined

// seed: remember warnings without showing them; warn: toast new ones; quiet: neither.
type Mode = 'seed' | 'warn' | 'quiet'

/** Takes a reading: what the gauges draw, and what it calls for: warnings, a reminder. */
export async function take($: EngineInterface, u: Usage | SessionUsage, mode: Mode): Promise<Snapshot> {
  const now = await $.clock.now()
  const startedAt = 'startedAt' in u ? u.startedAt : ((await readSnap($))?.startedAt ?? now)
  const s = snapshot(u, now, startedAt, (await readActivity($)).window)
  await writeSnap($, s)
  if (mode !== 'quiet') {
    // Context drops after /compact: let its warnings fire again later.
    if ((s.ctx ?? 0) < cfg.contextWarn) {
      for (const key of warned) if (key.startsWith('ctx:')) warned.delete(key)
    }
    for (const { key, text } of crossings(s, cfg, await readAccount($))) {
      if (warned.has(key)) continue
      warned.add(key)
      if (mode === 'warn' && cfg.toasts) $.ui.toast(text)
    }
  }
  armCacheWarning($, s)
  await watchLimits($, s)
  return s
}

/** Keeps readings for the forecast, and arms a reminder for a limit at its critical level. */
export async function watchLimits($: EngineInterface, s: Snapshot): Promise<void> {
  const limits = allLimits(s, await readAccount($))
  await update($, pace, p => record(p, limits, s.at))
  if (!cfg.resetNotify) return
  for (const l of limits) {
    if (l.percent < cfg.limitCritical || !l.resetsAt) continue
    const key = `${l.kind}:${l.resetsAt}`
    const wait = Date.parse(l.resetsAt) - s.at
    if (armedResets.has(key) || !(wait > 0)) continue
    armedResets.add(key)
    const name = nameOf(l, cfg.lang)
    $.clock.after(wait + 5000, () => void announceReset($, name).catch(() => undefined))
  }
}

async function announceReset($: EngineInterface, name: string): Promise<void> {
  const text = STRINGS[cfg.lang].restored(name)
  $.ui.toast(text)
  await $.ui.notify(text, { title: 'Claude' })
  await refresh($)
}

/** Between turns: the countdowns, and a change no hook told of. */
export async function refresh($: EngineInterface): Promise<void> {
  // A model switched by a path no hook hears (a shortcut, a picker) shows here.
  if ((await $.session.model().catch(() => modelId)) !== modelId) return syncModel($)
  await take($, await $.session.usage(), 'quiet')
  await estimateContext($)
}

/** After a model switch: its label, window, compaction point and effort, before any request. */
export async function syncModel($: EngineInterface): Promise<void> {
  await readModel($)
  const u = await $.session.usage({ breakdown: 'summary' })
  const b = u.context.breakdown
  const effort = await savedEffort($)
  const ultracode = await ultracodeOn($)
  await updateActivity($, a => ({
    ...a,
    // No label for a model the engine has no name for.
    model: b?.modelLabel ?? b?.model ?? a.model,
    estimate: b?.totalTokens ?? a.estimate,
    window: b?.rawMaxTokens ?? a.window,
    compactAt: b ? (b.isAutoCompactEnabled ? b.autoCompactThreshold : undefined) : a.compactAt,
    effort,
    ultracode,
  }))
  await take($, u, 'quiet')
}

/** Before the first response, what the context holds already, as /context estimates it. */
export async function estimateContext($: EngineInterface): Promise<void> {
  if ((await readSnap($))?.ctxTokens !== undefined || (await readActivity($)).estimate !== undefined) return
  const total = (await $.session.usage({ breakdown: 'summary' })).context.breakdown?.totalTokens
  if (total) await updateActivity($, a => ({ ...a, estimate: total }))
}

const LIVE_AGENT = new Set(['pending', 'running', 'waiting'])

export async function countAgents($: EngineInterface): Promise<void> {
  const agents = (await $.agent.list()).filter(a => LIVE_AGENT.has(a.status)).length
  await updateActivity($, a => (a.agents === agents ? a : { ...a, agents }))
}

/** When a compaction was last counted, so its two signals count it once. */
let compactedAt = 0

export async function countCompaction($: EngineInterface): Promise<void> {
  const now = await $.clock.now()
  if (now - compactedAt < 60_000) return
  compactedAt = now
  await updateActivity($, a => ({ ...a, compactions: (a.compactions ?? 0) + 1 }))
}

// Warn shortly before a warm cache expires while nobody is using the session.
function armCacheWarning($: EngineInterface, s: Snapshot): void {
  const at = s.cache?.isWarm ? s.cache.expiresAt : undefined
  if (!cfg.toasts || cfg.cacheWarnSeconds <= 0 || at === undefined || at === cacheWarnedFor) return
  cacheTimer?.cancel()
  const wait = at - cfg.cacheWarnSeconds * 1000 - s.at
  if (wait < 0) return
  cacheTimer = $.clock.after(wait, () => void cacheDue($, at).catch(() => undefined))
}

async function cacheDue($: EngineInterface, at: number): Promise<void> {
  const now = await $.clock.now()
  const u = await $.session.usage()
  // A request since then moved the expiry: a later arm covers it.
  if (u.promptCache?.expiresAt !== at || !u.promptCache.isWarm) return
  const info = await $.session.info()
  if (info.state?.status === 'busy') return
  cacheWarnedFor = at
  const secs = Math.max(1, Math.round((at - now) / 1000))
  $.ui.toast(STRINGS[cfg.lang].cacheExpiring(secs))
}
