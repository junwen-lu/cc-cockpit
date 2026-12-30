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
