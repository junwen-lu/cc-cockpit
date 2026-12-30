import type { EngineInterface } from 'claude-code'

import type { Account } from '../types'
import { ACCOUNT_KEEP_MS, credentialsDir, mayAsk, parseAccount, readShared, tokenFrom, USAGE_URL, usesOwnBilling, waitAfter } from './account'
import { crossings } from './figures'
import { warned, watchLimits } from './gauge'
import { ACCOUNT_KEY, cfg, readAccount, readSnap, writeAccount } from './state'

// The usage endpoint is asked at most this often while the session works, and this often between turns.
const WORKING_MS = 60_000
export const IDLE_MS = 5 * 60_000
// How often a session looks for an answer another one got.
const LOOK_MS = 5_000

let lookedAt = 0
// The latest look, which may still be waiting for the endpoint.
let looking: Promise<void> | undefined
// Whether the warnings due at the start are noted, so a later one is news.
let isSeeded = false

// Claude Code's own login: the macOS keychain, else its credentials file. With a
// config folder of its own (CLAUDE_CONFIG_DIR) the default keychain item is another
// account's, so only that folder's file is read.
async function readToken($: EngineInterface): Promise<string | undefined> {
  const custom = await $.env.get('CLAUDE_CONFIG_DIR')
  const { sysname } = await $.session.machine()
  if (sysname === 'Darwin' && !custom) {
    const ran = await $.process.run(['security', 'find-generic-password', '-s', 'Claude Code-credentials', '-w'], {
      timeoutMs: 5000,
    })
    const token = ran.exitCode === 0 ? tokenFrom(ran.stdout) : undefined
    if (token) return token
  }
  const dir = credentialsDir(custom, (await $.env.get('HOME')) || (await $.env.get('USERPROFILE')))
  const file = dir ? await $.fs.read(`${dir}/.credentials.json`).catch(() => undefined) : undefined
  return typeof file === 'string' ? tokenFrom(file) : undefined
}

// Billed elsewhere, a stored login's limits are not this session's.
async function isBilledElsewhere($: EngineInterface): Promise<boolean> {
  const billing = {
    clouds: [
      await $.env.get('CLAUDE_CODE_USE_BEDROCK'),
      await $.env.get('CLAUDE_CODE_USE_VERTEX'),
      await $.env.get('CLAUDE_CODE_USE_FOUNDRY'),
    ],
    keys: [
      await $.env.get('ANTHROPIC_API_KEY'),
      await $.env.get('ANTHROPIC_AUTH_TOKEN'),
      await $.env.get('ANTHROPIC_BASE_URL'),
      await $.settings.read({ key: 'apiKeyHelper' }).catch(() => undefined),
    ],
  }
  return usesOwnBilling(billing, ((await readSnap($))?.limits.length ?? 0) > 0)
}

/**
 * Per-model weekly limits (such as Fable) come only from the account's usage endpoint; a
 * subscription without them simply has no such rows. Asked for at most once in `every` ms
 * by all sessions together, sooner after a refusal; the others take its answer. Done once the answer shows, for
 * `/gauge`, which reports it.
 */
export async function fetchAccount($: EngineInterface, every = WORKING_MS): Promise<void> {
  if (!cfg.modelLimits) return
  const now = await $.clock.now()
  if (now - lookedAt < LOOK_MS) return looking
  lookedAt = now
  looking = look($, every, now)
  return looking
}

async function look($: EngineInterface, every: number, now: number): Promise<void> {
  if (await isBilledElsewhere($)) return
  const { value, version } = await $.store.get(ACCOUNT_KEY, { isVersioned: true })
  const shared = readShared(value, now)
  let a = shared.account
  // Shown while the request is under way, and when it fails.
  if (a) await showAccount($, a)
  if (mayAsk(shared, every, now)) {
    // The one session whose write goes through asks; the wait is over for that one alone.
    const claim = await $.store.set(ACCOUNT_KEY, { ...shared, triedAt: now, waitUntil: undefined }, { ifVersion: version })
    const token = claim.isSet ? await readToken($) : undefined
    if (token) {
      const res = await $.http.fetch(USAGE_URL, {
        headers: { Authorization: `Bearer ${token}`, 'anthropic-beta': 'oauth-2025-04-20' },
      })
      const got = res.ok ? parseAccount(res.text, now) : null
      if (got) a = got
      const refused = res.status === 429 ? (shared.refused ?? 0) + 1 : 0
      const waitUntil = refused > 0 ? waitAfter(res.headers, refused, now) : undefined
      await $.store.set(ACCOUNT_KEY, { triedAt: now, refused, waitUntil, account: a })
      if (got) await showAccount($, got)
    }
  }
  if (a) return
  const shown = await readAccount($)
  if (shown && now - shown.at > ACCOUNT_KEEP_MS) await writeAccount($, null)
}

async function showAccount($: EngineInterface, a: Account): Promise<void> {
  if ((await readAccount($))?.at === a.at) return
  const s = await readSnap($)
  // Noted before the limits show: a reading taken meanwhile would warn of them too.
  for (const { key, text } of s ? crossings(s, cfg, a) : []) {
    if (warned.has(key) || (isSeeded && !key.startsWith('model:'))) continue
    warned.add(key)
    if (cfg.toasts && isSeeded) $.ui.toast(text)
  }
  await writeAccount($, a)
  if (s) await watchLimits($, s)
}

/** Another login: the limits kept are the last one's. */
export async function forgetAccount($: EngineInterface): Promise<void> {
  await $.store.delete(ACCOUNT_KEY)
  await writeAccount($, null)
  lookedAt = 0
  await fetchAccount($)
}

/** At a session's start: its limits, whose warnings are noted and not shown, so a reload does not repeat them. */
export async function openAccount($: EngineInterface): Promise<void> {
  lookedAt = 0
  await fetchAccount($).catch(() => undefined)
  isSeeded = true
}
