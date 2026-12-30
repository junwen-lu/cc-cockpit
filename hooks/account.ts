import type { Account, Limit } from '../types'

export const USAGE_URL = 'https://api.anthropic.com/api/oauth/usage'

type Row = {
  kind?: unknown
  percent?: unknown
  percent_precise?: unknown
  resets_at?: unknown
  scope?: { model?: { display_name?: unknown } | null } | null
  scope_key?: unknown
}

const str = (v: unknown): string | undefined => (typeof v === 'string' && v ? v : undefined)
const pct = (r: Row): number | undefined => {
  const v = typeof r.percent_precise === 'number' ? r.percent_precise : r.percent
  return typeof v === 'number' && Number.isFinite(v) ? Math.round(v * 10) / 10 : undefined
}

/**
 * Whether the session is billed to something other than the claude.ai login: a
 * cloud provider switched on, or a key, a key helper or a gateway set. Those last
 * can be set and not used, so a session that reports subscription limits outranks
 * them.
 */
export function usesOwnBilling(set: { clouds: readonly (string | undefined)[]; keys: readonly unknown[] }, hasLimits: boolean): boolean {
  if (set.clouds.some(v => v && !['0', 'false', 'no', 'off'].includes(v.toLowerCase()))) return true
  return !hasLimits && set.keys.some(v => !!v)
}

/** The folder Claude Code keeps its credentials file in; undefined with no home to look in. */
export const credentialsDir = (custom: string | undefined, home: string | undefined): string | undefined =>
  custom || (home ? `${home}/.claude` : undefined)

/** The access token from Claude Code's stored credentials JSON. */
export function tokenFrom(json: string): string | undefined {
  try {
    const d = JSON.parse(json) as { claudeAiOauth?: { accessToken?: unknown } }
    return str(d.claudeAiOauth?.accessToken)
  } catch {
    return undefined
  }
}

/**
 * The usage endpoint's answer as the gauge uses it: a model-scoped weekly row
 * (present only when the subscription has such a limit, e.g. Fable) and the
 * session and weekly windows. Unknown shapes yield nothing.
 */
export function parseAccount(body: string, at: number): Account | null {
  let d: { limits?: unknown }
  try {
    d = JSON.parse(body) as { limits?: unknown }
  } catch {
    return null
  }
  if (!Array.isArray(d.limits)) return null
  const models: Limit[] = []
  const windows: Limit[] = []
  for (const r of d.limits as Row[]) {
    const percent = pct(r)
    if (percent === undefined) continue
    const resetsAt = str(r.resets_at)
    const model = str(r.scope?.model?.display_name)
    if (model) {
      const key = str(r.scope_key) ?? model.toLowerCase()
      models.push({ kind: `model:${key}`, label: model, percent, resetsAt })
    } else if (r.kind === 'session') {
      windows.push({ kind: 'five_hour', percent, resetsAt })
    } else if (r.kind === 'weekly_all') {
      windows.push({ kind: 'seven_day', percent, resetsAt })
    }
  }
  return { at, models, windows }
}

/**
 * What the sessions on this machine share about the usage endpoint: when one last asked,
 * how often in a row it refused and until when to wait for that, and its last answer. Each asking for itself, a few open
 * sessions are enough to be refused.
 */
export type Shared = { triedAt: number; refused?: number; waitUntil?: number; account?: Account }

/** How long an answer is shown when no newer one comes. */
export const ACCOUNT_KEEP_MS = 3_600_000
const WAIT_MS = 30_000
const WAIT_MOST_MS = 5 * 60_000

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null
const time = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined)

function readLimits(v: unknown, now: number): Limit[] {
  return (Array.isArray(v) ? v : []).flatMap((l: unknown): Limit[] => {
    if (!isObject(l) || typeof l.kind !== 'string' || typeof l.percent !== 'number') return []
    const resetsAt = str(l.resetsAt)
    // Reset since: what is used now is not known.
    if (resetsAt !== undefined && !(Date.parse(resetsAt) > now)) return []
    const label = str(l.label)
    return [{ kind: l.kind, percent: l.percent, ...(resetsAt && { resetsAt }), ...(label && { label }) }]
  })
}

/** The shared state as stored, whatever is there; an answer too old to show is left out. */
export function readShared(v: unknown, now: number): Shared {
  if (!isObject(v)) return { triedAt: 0 }
  const a = isObject(v.account) ? v.account : undefined
  const at = time(a?.at)
  const isFresh = at !== undefined && at <= now && now - at <= ACCOUNT_KEEP_MS
  return {
    triedAt: time(v.triedAt) ?? 0,
    refused: time(v.refused),
    waitUntil: time(v.waitUntil),
    account: a && isFresh ? { at, models: readLimits(a.models, now), windows: readLimits(a.windows, now) } : undefined,
  }
}

/**
 * Whether to ask again: `every` ms after the last time, or once the wait after a refusal is
 * over. A time to come, from a clock set back, does not count.
 */
export function mayAsk(x: Shared, every: number, now: number): boolean {
  if (x.waitUntil !== undefined && x.waitUntil - now <= ACCOUNT_KEEP_MS) return now >= x.waitUntil
  return x.triedAt > now || now - x.triedAt >= every
}

/**
 * Until when to leave the endpoint alone after a refusal (429), the `refused`-th in a row:
 * half a minute, as most pass at once, then twice as long each time; longer if it says so.
 */
export function waitAfter(headers: Record<string, string>, refused: number, now: number): number {
  const said = Number(headers['retry-after']) * 1000
  const wait = Math.min(WAIT_MOST_MS, WAIT_MS * 2 ** (refused - 1))
  return now + Math.min(ACCOUNT_KEEP_MS, Math.max(wait, Number.isFinite(said) ? said : 0))
}
