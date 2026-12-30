import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, SessionUsage, Timer } from 'claude-code'

import type { Account, Ended, Snapshot, Speed, Turn, Used, View } from '../types'
import {
  ACCOUNT_KEEP_MS,
  credentialsDir,
  mayAsk,
  parseAccount,
  readShared,
  tokenFrom,
  USAGE_URL,
  usesOwnBilling,
  waitAfter,
} from './account'
import { addRequest, lostTokens, NO_SPEND, sizeOf, spendSince, whyOf, type Spend } from './why'
import { addBags, addToDay, dayIn, dayOf, HISTORY_DAYS, historyText, isEmpty, keyOf, readDay, readHistoryArg, type Bag, type Day } from './history'
import { isLang, LANGS, nextLang, pickLang, STRINGS, type Lang } from './i18n'
import {
  allLimits,
  barPieces,
  COLOR,
  crossings,
  DEFAULTS,
  details,
  onlyOfLength,
  GAP,
  label,
  layout,
  layoutText,
  nameOf,
  nextView,
  readConfig,
  record,
  SEP,
  snapshot,
  tokens as tokenText,
  speedSeg,
  usdColor,
  usdText,
  whyText,
  cells,
  shownName,
  shownNotes,
  type Fit,
  type Item,
  type Part,
  type Config,
  type Usage,
} from './format'

// Bump a tag when its type's fields change: it declines what an older version
// stored, which outlives a reload.
const snap = atom({ plugin: 'usage-gauge', key: 'snap' } as const, null, { shape: 'snap-2' })
const account = atom({ plugin: 'usage-gauge', key: 'account' } as const, null, { shape: 'account-1' })
const activity = atom(
  { plugin: 'usage-gauge', key: 'activity' } as const,
  { turns: 0, tools: 0, agents: 0, input: { fresh: 0, cacheRead: 0, cacheWrite: 0 } },
  { shape: 'activity-2' },
)
const view = atom({ plugin: 'usage-gauge', key: 'view' } as const, 'full' as View)
const VIEW_KEY = 'view'
/** The language drawn now; a drawing reads it, so a switch redraws. */
const langNow = atom({ plugin: 'usage-gauge', key: 'lang' } as const, 'en' as Lang)
const LANG_KEY = 'lang'
/** The language the settings ask for, when no /gauge-lang choice overrides them. */
let autoLang: Lang = 'en'
const pace = atom({ plugin: 'usage-gauge', key: 'pace' } as const, {}, { shape: 'pace-1' })
const lastTurn = atom({ plugin: 'usage-gauge', key: 'turn' } as const, null, { shape: 'turn-1' })
/** The latest main-loop turns, newest last, for their end lines. */
const ended = atom({ plugin: 'usage-gauge', key: 'ended' } as const, [] as Ended[], { shape: 'ended-1' })
const ENDED_KEEP = 200
/** The speed of the request that wrote each reply on screen, by message id. */
const replies = atom({ plugin: 'usage-gauge', key: 'replies' } as const, {} as Record<string, Speed>, { shape: 'replies-1' })
const REPLIES_KEEP = 500
/** The end line whose answer was last copied, drawn as copied. */
const copiedLine = atom({ plugin: 'usage-gauge', key: 'copied' } as const, null as string | null)

// The usage endpoint is polled at most this often after a turn, and between turns this often.
const ACCOUNT_MIN_MS = 60_000
const ACCOUNT_POLL_MS = 5 * 60_000
// How often a session looks for an answer another one got.
const ACCOUNT_LOOK_MS = 5_000
const ACCOUNT_KEY = 'account'
// After /clear or a resume, how long until the new session is there to read.
const REOPEN_MS = 200
const LIVE_AGENT = new Set(['pending', 'running', 'waiting'])

let cfg: Config = DEFAULTS
// Warnings already shown, by key; seeded at session.start so a reload or a
// resume does not repeat them.
const warned = new Set<string>()
let cacheTimer: Timer | undefined
let cacheWarnedFor: number | undefined
let accountAt = 0
// Whether the warnings due at the start are noted, so a later one is news.
let isSeeded = false
// Reset reminders armed, by limit kind and reset time.
const armedResets = new Set<string>()
// The figures when the turn began, for the last turn's deltas.
let base: { ctxTokens?: number; usd?: number; tools: number; limits: Map<string, number> } | undefined

// seed: remember warnings without showing them; warn: toast new ones; quiet: neither.
type Mode = 'seed' | 'warn' | 'quiet'

async function take($: EngineInterface, u: Usage | SessionUsage, mode: Mode): Promise<Snapshot> {
  const now = await $.clock.now()
  const startedAt = 'startedAt' in u ? u.startedAt : ((await read($, snap))?.startedAt ?? now)
  const s = snapshot(u, now, startedAt, (await read($, activity)).window)
  await update($, snap, () => s)
  if (mode !== 'quiet') {
    // Context drops after /compact: let its warnings fire again later.
    if ((s.ctx ?? 0) < cfg.contextWarn) {
      for (const key of warned) if (key.startsWith('ctx:')) warned.delete(key)
    }
    for (const { key, text } of crossings(s, cfg, await read($, account))) {
      if (warned.has(key)) continue
      warned.add(key)
      if (mode === 'warn' && cfg.toasts) $.ui.toast(text)
    }
  }
  armCacheWarning($, s)
  await watchLimits($, s)
  return s
}

// Keep readings for the forecast, and arm a reminder for a limit at its critical level.
async function watchLimits($: EngineInterface, s: Snapshot): Promise<void> {
  const limits = allLimits(s, await read($, account))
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
  await refresh($, 'quiet')
}

async function refresh($: EngineInterface, mode: Mode): Promise<void> {
  // A model switched by a path no hook hears (a shortcut, a picker) shows here.
  if ((await $.session.model().catch(() => modelId)) !== modelId) return syncModel($)
  await take($, await $.session.usage(), mode)
  await estimateContext($)
}

// How many requests of the latest turn wrote text. One that goes on with a turn whose
// line waits for subagents starts at one: its line covers both.
let replied: { turnId: string; replies: number } | undefined
let isWaitedFor = false
// Under this many tokens the wait for the first one is most of the time.
const SPEED_MIN_TOKENS = 100

/**
 * Timed over the whole request, not from the first chunk: a response can
 * arrive buffered, all its chunks in the last few milliseconds.
 */
const speedOf = (x: { tokens: number; ms: number } | undefined): Speed | undefined =>
  x && x.tokens > 0 && x.ms > 0
    ? { tps: Math.max(1, Math.round((x.tokens / x.ms) * 1000)), isShort: x.tokens < SPEED_MIN_TOKENS }
    : undefined

// Replies by message id: when each was first drawn, and how its text ends.
const drawnReplies = new Map<string, { at: number; tail: string }>()
// Speeds claimed while drawing, which may not write state: stored at the next request.
const claimedLate = new Map<string, Speed>()
// The latest request whose reply was not drawn by the time it finished.
let unclaimed: { answer: string; speed: Speed } | undefined
const tailOf = (text: string): string => text.trim().slice(-200)

/**
 * Gives a finished request's speed to the reply it wrote. The reply is usually
 * drawn just before the request ends; one drawn before the request was sent is
 * an earlier message, whatever its text.
 */
async function claimSpeed($: EngineInterface, answer: string, sentAt: number, x: Speed): Promise<void> {
  const text = answer.trim()
  if (!text) return
  const id = [...drawnReplies].reverse().find(([, r]) => r.at >= sentAt && r.tail && text.endsWith(r.tail))?.[0]
  if (id) await keepSpeeds($, [[id, x]])
  else unclaimed = { answer: text, speed: x }
}

const keepSpeeds = ($: EngineInterface, own: [string, Speed][]): Promise<unknown> =>
  update($, replies, all => Object.fromEntries([...Object.entries(all), ...own].slice(-REPLIES_KEEP)))

const LEVELS = new Set(['low', 'medium', 'high', 'xhigh', 'max'])
const level = (v: unknown): string | undefined => (typeof v === 'string' && LEVELS.has(v) ? v : undefined)
// The main loop's model id, as last read.
let modelId: string | undefined
// The effort its last request ran at: /clear keeps it, and no setting has one chosen for this session only.
let ranAt: { model: string | undefined; effort: string | undefined } | undefined

/**
 * The effort the session will run at, before a request says: the
 * CLAUDE_CODE_EFFORT_LEVEL pin, else the level /effort saved for the model.
 * Undefined when neither says: the model's own default is not readable, and the
 * top-level `effortLevel` is not it (Opus 5.6 runs at medium with that at high).
 * The next request (turn.step) tells, as it does for a level chosen for this
 * session only.
 */
async function savedEffort($: EngineInterface, id: string | undefined): Promise<string | undefined> {
  const pinned = level(await $.env.get('CLAUDE_CODE_EFFORT_LEVEL').catch(() => undefined))
  if (pinned) return pinned
  const per = (await $.settings.read({ key: 'modelSettings' }).catch(() => undefined)) as
    | Record<string, { effortLevel?: unknown } | undefined>
    | undefined
  return level(id ? per?.[id]?.effortLevel : undefined)
}

const ultracodeOn = async ($: EngineInterface): Promise<boolean> =>
  (await $.settings.read({ key: 'ultracode' }).catch(() => undefined)) === true

/** After a model switch: its label, window, compaction point and effort, before any request. */
async function syncModel($: EngineInterface): Promise<void> {
  modelId = await $.session.model().catch(() => undefined)
  const u = await $.session.usage({ breakdown: 'summary' })
  const b = u.context.breakdown
  const effort = await savedEffort($, modelId)
  const ultracode = await ultracodeOn($)
  await update($, activity, a => ({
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

async function countAgents($: EngineInterface): Promise<void> {
  const agents = (await $.agent.list()).filter(a => LIVE_AGENT.has(a.status)).length
  await update($, activity, a => (a.agents === agents ? a : { ...a, agents }))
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

/** The locale programs here follow: the first set of the three POSIX names. Windows sets none. */
async function localeOf($: EngineInterface): Promise<string | undefined> {
  return (await $.env.get('LC_ALL')) || (await $.env.get('LC_MESSAGES')) || (await $.env.get('LANG')) || undefined
}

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

// Per-model weekly limits (such as Fable) come only from the account's usage
// endpoint; a subscription without them simply has no such rows.
// Asked for at most once in `every` ms by all sessions together; the others take its answer.
async function fetchAccount($: EngineInterface, every = ACCOUNT_MIN_MS): Promise<void> {
  if (!cfg.modelLimits) return
  const now = await $.clock.now()
  if (now - accountAt < ACCOUNT_LOOK_MS) return
  accountAt = now
  // Billed elsewhere, a stored login's limits are not this session's.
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
  if (usesOwnBilling(billing, ((await read($, snap))?.limits.length ?? 0) > 0)) return
  const { value, version } = await $.store.get(ACCOUNT_KEY, { isVersioned: true })
  const shared = readShared(value, now)
  let a = shared.account
  // Shown while the request is under way, and when it fails.
  if (a) await showAccount($, a)
  if (mayAsk(shared, every, now)) {
    // The one session whose write goes through asks.
    const claim = await $.store.set(ACCOUNT_KEY, { ...shared, triedAt: now }, { ifVersion: version })
    const token = claim.isSet ? await readToken($) : undefined
    if (token) {
      const res = await $.http.fetch(USAGE_URL, {
        headers: { Authorization: `Bearer ${token}`, 'anthropic-beta': 'oauth-2025-04-20' },
      })
      const got = res.ok ? parseAccount(res.text, now) : null
      if (got) a = got
      await $.store.set(ACCOUNT_KEY, { triedAt: now, waitUntil: waitAfter(res, now), account: a })
      if (got) await showAccount($, got)
    }
  }
  if (!a) await update($, account, x => (x && now - x.at > ACCOUNT_KEEP_MS ? null : x))
}

async function showAccount($: EngineInterface, a: Account): Promise<void> {
  if ((await read($, account))?.at === a.at) return
  await update($, account, () => a)
  const s = await read($, snap)
  if (!s) return
  await watchLimits($, s)
  for (const { key, text } of crossings(s, cfg, a)) {
    if (warned.has(key) || !key.startsWith('model:')) continue
    warned.add(key)
    if (cfg.toasts && isSeeded) $.ui.toast(text)
  }
}

/** Another login: the limits kept are the last one's. */
async function forgetAccount($: EngineInterface): Promise<void> {
  await $.store.delete(ACCOUNT_KEY)
  await update($, account, () => null)
  accountAt = 0
  await fetchAccount($)
}

/** Before the first response, what the context holds already, as /context estimates it. */
async function estimateContext($: EngineInterface): Promise<void> {
  if ((await read($, snap))?.ctxTokens !== undefined || (await read($, activity)).estimate !== undefined) return
  const total = (await $.session.usage({ breakdown: 'summary' })).context.breakdown?.totalTokens
  if (total) await update($, activity, a => ({ ...a, estimate: total }))
}

function limitPercents(s: Snapshot | null, a: Parameters<typeof allLimits>[1]): Map<string, number> {
  return new Map(s ? allLimits(s, a).map(l => [label(l), l.percent] as const) : [])
}

/** When a compaction was last counted, so its two signals count it once. */
let compactedAt = 0

async function countCompaction($: EngineInterface): Promise<void> {
  const now = await $.clock.now()
  if (now - compactedAt < 60_000) return
  compactedAt = now
  await update($, activity, a => ({ ...a, compactions: (a.compactions ?? 0) + 1 }))
}

/**
 * What the session has run up since this mod loaded, only ever growing, so that any
 * stretch of it is one reading less another: all tokens, the subagents' cost, where the
 * main thread's went, and its requests' output and time, for the speed.
 */
type Tally = { used: Used; agentUsd: number; spend: Spend; timed: { tokens: number; ms: number; requests: number } }
let tally: Tally = { used: { input: 0, output: 0 }, agentUsd: 0, spend: NO_SPEND, timed: { tokens: 0, ms: 0, requests: 0 } }

type Counted = { input_tokens: number; cache_creation_input_tokens: number; cache_read_input_tokens: number; output_tokens: number }

function countUsed(u: Counted | null): void {
  if (!u) return
  const { input, output } = tally.used
  tally = {
    ...tally,
    used: {
      input: input + (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0),
      output: output + (u.output_tokens || 0),
    },
  }
}

// Each subagent's cost so far: the engine drops it from its list once it is done.
const agentCosts = new Map<string, number>()

async function countAgentUsd($: EngineInterface): Promise<void> {
  for (const { id, cost } of await $.agent.list()) {
    const before = agentCosts.get(id) ?? 0
    if (!cost || cost.usd <= before) continue
    tally = { ...tally, agentUsd: tally.agentUsd + cost.usd - before }
    agentCosts.set(id, cost.usd)
  }
}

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
async function countSpent($: EngineInterface, usage?: (Counted & { model: string }) | null): Promise<void> {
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
async function keepHistory($: EngineInterface): Promise<void> {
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

/** The size of the main thread's last request, which the cache holds, and its message count. */
let held: { tokens: number; messages: number } | undefined

/** When a main-loop turn began, and the session's cost and tally then. */
type Start = { at: number; usd?: number; tally: Tally }
/**
 * The latest turns' starts. An end line closes the time it gives, not always one turn:
 * after a turn that left subagents working, the line under their result counts from
 * that turn's start.
 */
const starts: Start[] = []
const STARTS_KEEP = 50

/**
 * The main loop's turn under way, and the end line drawn for it, which comes just
 * before `turn.complete`. From `turn.start`, not the prompt: one typed during a turn
 * joins that turn, and a turn can start without one.
 */
let running: { turnId: string; start: Start; line?: { id: string; durationMs: number; start: Start } } | undefined

// End lines of turns this mod did not see: never the turn under way's.
const strangers = new Set<string>()

/** The turn an end line closes: the one it was drawn for, the one just ending, or the only one of its length. */
async function turnOf($: EngineInterface, id: string, durationMs: number): Promise<Ended | undefined> {
  const list = await read($, ended)
  const own = list.findLast(x => x.line === id)
  if (own) return own
  const now = strangers.has(id) ? undefined : await turnNow($, id, durationMs)
  if (!now) strangers.add(id)
  return now ?? onlyOfLength(list, durationMs)
}

/**
 * The turn that just ended, read afresh: for an end line drawn before
 * `turn.complete` has recorded it. Its duration reaches back to a turn's start; any
 * other line is an earlier turn's.
 */
async function turnNow($: EngineInterface, id: string, durationMs: number): Promise<Ended | undefined> {
  if (!running) return undefined
  const from = (await $.clock.now()) - durationMs
  const off = (x: Start) => Math.abs(x.at - from)
  const start = starts.reduce((a, b) => (off(b) <= off(a) ? b : a), running.start)
  if (off(start) > 1500) return undefined
  running.line = { id, durationMs, start }
  const rows = await $.session.messages({ last: 40 })
  if ('deny' in rows) return undefined
  const answer = [...rows].reverse().find(m => m.role === 'assistant' && m.text.trim() !== '')?.text ?? ''
  return { durationMs, answer, ...(await figuresSince($, start)) }
}

/** What the session has cost and used since `start`, why, and its speed. */
async function figuresSince($: EngineInterface, start: Start, u?: Usage): Promise<Partial<Ended>> {
  await countAgentUsd($).catch(() => undefined)
  const total = (u ?? (await $.session.usage())).cost?.usd
  const { used, agentUsd, spend, timed } = tally
  const from = start.tally
  const usd = start.usd !== undefined && total !== undefined ? total - start.usd : undefined
  const requests = timed.requests - from.timed.requests
  return {
    usd,
    used:
      used.output > from.used.output
        ? { input: used.input - from.used.input, output: used.output - from.used.output }
        : undefined,
    why: usd !== undefined && cfg.costReason ? whyOf(usd, agentUsd - from.agentUsd, spendSince(spend, from.spend), cfg) : undefined,
    ...speedOf({ tokens: timed.tokens - from.timed.tokens, ms: timed.ms - from.timed.ms }),
    isAverage: requests > 1,
  }
}

/**
 * The first figures of a session: at the start, and again after /clear or a resume, which
 * go on in this process with all the state empty.
 */
async function openSession($: EngineInterface): Promise<void> {
  await update($, langNow, () => cfg.lang)
  // The view chosen in an earlier session.
  const kept = await $.store.get(VIEW_KEY)
  if (kept === 'full' || kept === 'limits' || kept === 'off') await update($, view, () => kept)
  // The window /context measures against (a compaction window may be smaller
  // than the model's), so the percent agrees with /context from the start.
  const first = await $.session.usage({ breakdown: 'summary' })
  seenUsd = first.cost?.usd
  const b = first.context.breakdown
  if (b) {
    await update($, activity, a => ({
      ...a,
      window: b.rawMaxTokens,
      compactAt: b.isAutoCompactEnabled ? b.autoCompactThreshold : undefined,
      model: a.model ?? b.modelLabel ?? b.model,
      estimate: b.totalTokens,
    }))
  }
  // The effort before the first request says it.
  modelId = await $.session.model().catch(() => undefined)
  const effort = (await savedEffort($, modelId)) ?? (ranAt?.model === modelId ? ranAt?.effort : undefined)
  const ultracode = await ultracodeOn($)
  await update($, activity, a => ({ ...a, effort: a.effort ?? effort, ultracode }))
  await take($, first, 'seed')
  // Seed per-model warnings too, so a reload does not repeat them.
  accountAt = 0
  await fetchAccount($).catch(() => undefined)
  const s = await read($, snap)
  if (s) for (const c of crossings(s, cfg, await read($, account))) warned.add(c.key)
  isSeeded = true
}

/** Opens the session unless it is: its state is empty until then. */
async function reopen($: EngineInterface): Promise<void> {
  if (!(await read($, snap))) await openSession($)
}

export const register: Register = (on, options) => {
  cfg = readConfig(options)

  on('session.start', async ($, e, next) => {
    const result = await next(e)
    // Subagents from before this mod loaded are no turn's to come.
    await countAgentUsd($).catch(() => undefined)
    // Follow Claude Code's own language unless the person chose one.
    const setting = await $.settings.read({ key: 'language' }).catch(() => undefined)
    autoLang = pickLang(cfg.language, setting, await localeOf($))
    // A language chosen with /gauge-lang, in this session or an earlier one.
    const chosen = await $.store.get(LANG_KEY)
    cfg = { ...cfg, lang: isLang(chosen) ? chosen : autoLang }
    // The gauges draw under the prompt; clear any status line an older
    // version of this mod left behind.
    $.ui.status(undefined)
    await $.command.register({
      name: 'gauge',
      description: 'Show Claude usage in detail: context, rate limits, prompt cache, cost',
    })
    await $.command.register({
      name: 'gauge-view',
      description: 'Switch the usage gauges: full, limits only, or off (no argument cycles)',
      argumentHint: '[full|limits|off]',
      immediate: true,
    })
    await $.command.register({
      name: 'gauge-lang',
      description: 'Switch the language of the usage gauges (no argument takes the next one; auto follows settings)',
      argumentHint: `[${LANGS.join('|')}|auto]`,
      immediate: true,
    })
    await $.command.register({
      name: 'gauge-history',
      description: 'Show what recent days cost, by day, project and model (7 days; give a number for more, or clear)',
      argumentHint: '[days|clear]',
    })
    await openSession($)
    // Keep countdowns and the agent count fresh between turns.
    $.clock.every(cfg.refreshSeconds * 1000, () => {
      void reopen($)
        .then(() => refresh($, 'quiet'))
        .catch(() => undefined)
      void countAgents($).catch(() => undefined)
      void fetchAccount($, ACCOUNT_POLL_MS).catch(() => undefined)
      // A long turn, or subagents working on after one.
      void keepHistory($).catch(() => undefined)
    })
    return result
  })

  on('turn.start', async ($, e, next) => {
    if (e.agentId !== undefined) return next(e)
    const s = await read($, snap)
    await countAgentUsd($).catch(() => undefined)
    const usd = (await $.session.usage()).cost?.usd
    // A resumed session's earlier cost is not today's, and a cleared one starts over.
    if (!isCounting || seenUsd === undefined || (usd !== undefined && usd < seenUsd)) seenUsd = usd
    const start = { at: await $.clock.now(), usd, tally }
    running = { turnId: e.turnId, start }
    starts.push(start)
    if (starts.length > STARTS_KEEP) starts.shift()
    replied = { turnId: e.turnId, replies: isWaitedFor ? 1 : 0 }
    isWaitedFor = false
    base = {
      ctxTokens: s?.ctxTokens,
      usd,
      tools: (await read($, activity)).tools,
      limits: limitPercents(s, await read($, account)),
    }
    return next(e)
  }).catch(($, e, next) => next(e))

  on('tool.call', async ($, e, next) => {
    await update($, activity, a => ({ ...a, tools: a.tools + 1 }))
    return next(e)
  }).catch(($, e, next) => next(e))

  // The effort the main thread runs at, as its requests carry it (it follows /effort).
  on('turn.step', async function* ($, e, next) {
    if (e.agentId === undefined) {
      const effort = e.effort === undefined ? undefined : String(e.effort)
      ranAt = { model: modelId, effort }
      // Ultracode is a setting, not an effort level: requests do not carry it.
      const ultracode = await ultracodeOn($)
      await update($, activity, a =>
        a.effort === effort && !!a.ultracode === ultracode ? a : { ...a, effort, ultracode },
      ).catch(() => undefined)
    }
    if (e.agentId !== undefined) {
      const result = yield* next(e)
      countUsed(result.usage)
      // At each request: the engine drops the agent, and its cost, once it is done.
      await countAgentUsd($).catch(() => undefined)
      await countSpent($, result.usage).catch(() => undefined)
      return result
    }
    // Fewer messages than before: another conversation (cleared, compacted, rewound).
    const had = held ? (e.messageCount < held.messages ? 0 : held.tokens) : ((await read($, snap))?.ctxTokens ?? 0)
    const sentAt = await $.clock.now()
    unclaimed = undefined
    if (claimedLate.size > 0) {
      const late = [...claimedLate]
      await keepSpeeds($, late)
        .then(() => late.forEach(([id]) => claimedLate.delete(id)))
        .catch(() => undefined)
    }
    const result = yield* next(e)
    countUsed(result.usage)
    const took = (await $.clock.now()) - sentAt
    await countSpent($, result.usage).catch(() => undefined)
    if (result.usage) {
      held = { tokens: sizeOf(result.usage), messages: e.messageCount }
      const lost = lostTokens(result.usage, had)
      const causes = lost > 0 ? (await $.session.usage()).promptCache?.lastMissCauses : undefined
      tally = { ...tally, spend: addRequest(tally.spend, result.usage, lost, causes) }
    }
    const tokens = result.usage?.output_tokens ?? 0
    if (tokens > 0 && took > 0) {
      const { timed } = tally
      tally = { ...tally, timed: { tokens: timed.tokens + tokens, ms: timed.ms + took, requests: timed.requests + 1 } }
      if (replied?.turnId !== e.turnId) replied = { turnId: e.turnId, replies: 0 }
      if (result.answer.trim()) replied.replies++
      // A turn's only reply: the end line right under it has the speed already.
      const isOnly = result.toolUses.length === 0 && replied.replies <= 1 && cfg.turnFooter
      const own = isOnly ? undefined : speedOf({ tokens, ms: took })
      if (own) await claimSpeed($, result.answer, sentAt, own).catch(() => undefined)
    }
    return result
  })

  on('command.run', { command: 'login' }, async ($, e, next) => {
    const result = await next(e)
    await forgetAccount($).catch(() => undefined)
    return result
  }).catch(($, e, next) => next(e))
  on('command.run', { command: 'logout' }, async ($, e, next) => {
    const result = await next(e)
    await forgetAccount($).catch(() => undefined)
    return result
  }).catch(($, e, next) => next(e))

  // /model and /config: show the new model at once, not at the next request.
  on('command.run', { command: 'model' }, async ($, e, next) => {
    const result = await next(e)
    await syncModel($).catch(() => undefined)
    return result
  }).catch(($, e, next) => next(e))
  on('config.set', async ($, e, next) => {
    const result = await next(e)
    if (e.key === 'model') await syncModel($).catch(() => undefined)
    return result
  }).catch(($, e, next) => next(e))
  // /effort: a level named (unless the environment pins one), else what the picker saved.
  on('command.run', { command: 'effort' }, async ($, e, next) => {
    const result = await next(e)
    ranAt = undefined
    const named = level(e.args.trim().toLowerCase())
    const pinned = level(await $.env.get('CLAUDE_CODE_EFFORT_LEVEL').catch(() => undefined))
    const effort = pinned ?? named ?? (await savedEffort($, modelId))
    const ultracode = await ultracodeOn($)
    await update($, activity, a => ({ ...a, effort, ultracode })).catch(() => undefined)
    return result
  }).catch(($, e, next) => next(e))

  on('turn.complete', async ($, e, next) => {
    const result = await next(e)
    const sum = e.usage
    if (sum) {
      await update($, activity, a => ({
        ...a,
        input: {
          fresh: a.input.fresh + sum.input_tokens,
          cacheRead: a.input.cacheRead + sum.cache_read_input_tokens,
          cacheWrite: a.input.cacheWrite + sum.cache_creation_input_tokens,
        },
      }))
    }
    if (e.agentId !== undefined) return result
    const u = await $.session.usage({ breakdown: 'summary' })
    // Before anything slow: the turn's end line may be drawing now.
    const own = running?.turnId === e.turnId ? running : undefined
    // The line drawn for it: of its very length, or reaching back to an earlier turn.
    const isIts = own?.line && (own.line.durationMs === e.durationMs || own.line.start !== own.start)
    const line = isIts ? own.line : undefined
    const start = line?.start ?? own?.start
    running = undefined
    const figures = start && (await figuresSince($, start, u))
    const turn: Ended = { durationMs: line?.durationMs ?? e.durationMs, line: line?.id, answer: e.answer, ...figures }
    await update($, ended, list => [...list, turn].slice(-ENDED_KEEP))
    const b = u.context.breakdown
    await update($, activity, a => ({
      ...a,
      turns: a.turns + 1,
      model: b?.modelLabel ?? e.usage?.model ?? a.model,
      compactAt: b?.isAutoCompactEnabled ? b.autoCompactThreshold : undefined,
      window: b?.rawMaxTokens ?? a.window,
    }))
    await countAgents($).catch(() => undefined)
    await fetchAccount($).catch(() => undefined)
    const s = await take($, u, 'quiet')
    const act = await read($, activity)
    const after = limitPercents(s, await read($, account))
    const last: Turn = {
      durationMs: e.durationMs,
      tools: act.tools - (base?.tools ?? act.tools),
      ctxDelta:
        base?.ctxTokens !== undefined && s.ctxTokens !== undefined ? s.ctxTokens - base.ctxTokens : undefined,
      usdDelta: base?.usd !== undefined && s.usd !== undefined ? s.usd - base.usd : undefined,
      limits: [...after].flatMap(([name, pct]) => {
        const before = base?.limits.get(name)
        return before === undefined ? [] : [{ label: name, delta: pct - before }]
      }),
      tokens: e.usage && {
        input: e.usage.input_tokens,
        output: e.usage.output_tokens,
        cacheRead: e.usage.cache_read_input_tokens,
        cacheWrite: e.usage.cache_creation_input_tokens,
      },
    }
    await update($, lastTurn, () => last)
    base = undefined
    await keepHistory($).catch(() => undefined)
    return result
  })

  on('session.end', async ($, e, next) => {
    await keepHistory($).catch(() => undefined)
    // After /clear or a resume the process goes on with another session's cost.
    seenUsd = undefined
    isCounting = false
    const result = await next(e)
    // Once the next session has taken this one's place; no session.start fires for it.
    if (e.reason === 'clear' || e.reason === 'resume') $.clock.after(REOPEN_MS, () => void openSession($).catch(() => undefined))
    return result
  }).catch(($, e, next) => next(e))

  // Count the main conversation's compactions: by the boundary row a compaction
  // writes, and by the PostCompact hook, in case a plugin answers one of them
  // before this one sees it. Both seen for one compaction count it once.
  on('session.append', { door: 'compaction' }, async ($, e, next) => {
    const result = await next(e)
    if (!e.agentId && e.message.type === 'system' && e.message.name === 'compact_boundary') await countCompaction($)
    return result
  }).catch(($, e, next) => next(e))
  on('classic.PostCompact', async ($, e, next) => {
    const result = await next(e)
    if (!e.agent_id) await countCompaction($)
    return result
  }).catch(($, e, next) => next(e))

  on('session.measure', async ($, e, next) => {
    await take($, e, 'warn')
    void estimateContext($).catch(() => undefined)
    void fetchAccount($).catch(() => undefined)
    return next(e)
  })

  on('command.run', { command: 'gauge' }, async $ => {
    const u = await $.session.usage({ breakdown: 'summary' })
    await fetchAccount($).catch(() => undefined)
    const s = await take($, u, 'quiet')
    const a = await read($, account)
    const act = await read($, activity)
    const turn = await read($, lastTurn)
    const summary = layoutText(layout(s, cfg, a, act, turn))
    const categories = u.context.breakdown?.categories ?? []
    return {
      text: ['```', ...summary, '```', '', details(s, cfg, categories, u.promptCache?.lastMissCauses, a, act, turn)].join('\n'),
      isTextDisplayOnly: true,
    }
  })

  on('command.run', { command: 'gauge-history' }, async ($, e) => {
    const H = STRINGS[cfg.lang].history
    const want = readHistoryArg(e.args)
    if (want === undefined) return { text: H.unknown(e.args.trim()), isTextDisplayOnly: true }
    if (want === 'clear') {
      await countSpent($).catch(() => undefined)
      unkept = {}
      for (const key of await $.store.keys()) if (dayIn(key) !== undefined) await $.store.delete(key)
      return { text: H.cleared, isTextDisplayOnly: true }
    }
    if (!cfg.history) return { text: H.off, isTextDisplayOnly: true }
    await keepHistory($).catch(() => undefined)
    const now = await $.clock.now()
    const oldest = dayOf(now, want - 1)
    const known = (await $.store.keys()).flatMap(key => dayIn(key) ?? []).sort()
    const days = new Map<string, Day>()
    for (const day of known) if (day >= oldest) days.set(day, readDay(await $.store.get(keyOf(day))))
    return { text: historyText(days, want, now, known[0], cfg.lang), isTextDisplayOnly: true }
  })

  on('command.run', { command: 'gauge-lang' }, async ($, e) => {
    const want = nextLang(cfg.lang, e.args)
    if (!want) return { text: STRINGS[cfg.lang].langUnknown(e.args.trim(), LANGS), isTextDisplayOnly: true }
    const lang = want === 'auto' ? autoLang : want
    cfg = { ...cfg, lang }
    if (want === 'auto') await $.store.delete(LANG_KEY)
    else await $.store.set(LANG_KEY, want)
    await update($, langNow, () => lang)
    return { text: STRINGS[lang].langSet(want === 'auto'), isTextDisplayOnly: true }
  })

  on('command.run', { command: 'gauge-view' }, async ($, e) => {
    const t = STRINGS[cfg.lang]
    const want = nextView(await read($, view), e.args)
    if (!want) return { text: t.viewUnknown(e.args.trim()), isTextDisplayOnly: true }
    await update($, view, () => want)
    await $.store.set(VIEW_KEY, want)
    return { text: t.viewSet(t.views[want]), isTextDisplayOnly: true }
  })

  // Draw three lines under the prompt's hint line: context, limits, the rest.
  // Each turn's end line ("Baked for 3s"): what the turn cost and a button that
  // copies its answer. The line names no turn, so its duration finds it.
  on('ui.render', { component: 'TurnDuration' }, async ($, e, next) => {
    const line = await next(e)
    if (e.props.waitingFor && running) isWaitedFor = true
    if (!cfg.turnFooter || e.surface !== 'terminal' || e.props.waitingFor) return line
    const id = e.requestId
    const turn = await turnOf($, id, e.props.durationMs)
    if (!turn) return line
    const t = STRINGS[await read($, langNow)]
    const usd = turn.usd !== undefined && turn.usd > 0 && cfg.showCost !== 'never' ? turn.usd : undefined
    const answer = turn.answer
    const ran = turn.tps !== undefined ? speedSeg({ tps: turn.tps, isShort: turn.isShort }, cfg) : undefined
    // The reason goes when the line would not fit with it; a line cut or wrapped says less.
    const words = usd !== undefined && turn.why ? whyText(turn.why, await read($, langNow)) : ''
    const rest = [
      usd !== undefined ? t.turnCost + usdText(usd) : '',
      ran ? (turn.isAverage ? t.average : '') + ran.text : '',
      turn.used ? `↑in ${tokenText(turn.used.input)} ↓out ${tokenText(turn.used.output)}` : '',
    ].filter(Boolean)
    const taken = cells(rest.join(SEP) + words + (answer ? `     ${t.copiedMark}` : '')) + 2
    const why = taken <= (e.viewport?.columns ?? Infinity) ? words : ''
    const { Box, Button, Text } = $.ui.resolve(e)
    // A click reaches a Button only in the fullscreen terminal; on the main
    // screen the line points to /copy, which copies the latest answer.
    const isClickable = e.viewport?.isFullscreen === true
    const isCopied = (await read($, copiedLine)) === id
    // A line of its own under the end line, lined up with its text.
    return (
      <Box flexDirection="column">
        {line}
        <Box flexDirection="row" paddingLeft={2}>
          {usd !== undefined && <Text dimColor>{t.turnCost}</Text>}
          {usd !== undefined && <Text color={usdColor(usd, cfg)}>{usdText(usd)}</Text>}
          {why && <Text dimColor>{why}</Text>}
          {usd !== undefined && ran && <Text dimColor>{SEP}</Text>}
          {ran && turn.isAverage && <Text dimColor>{t.average}</Text>}
          {ran && (ran.color ? <Text color={ran.color}>{ran.text}</Text> : <Text dimColor>{ran.text}</Text>)}
          {turn.used && (
            <Text dimColor>
              {usd !== undefined || ran ? SEP : ''}↑in {tokenText(turn.used.input)} ↓out {tokenText(turn.used.output)}
            </Text>
          )}
          {(usd !== undefined || ran || turn.used) && answer && <Text>{'     '}</Text>}
          {answer && isClickable && (
            <Button
              key={`copy:${id}`}
              plain
              dimColor
              label={isCopied ? t.copiedMark : t.copy}
              onPress={async press => {
                const done = await $.ui.copy({ text: answer, surface: press.surface })
                if (done.isCopied) await update($, copiedLine, () => id)
                await $.ui.toast(done.isCopied ? t.copied : t.copyFailed(done.reason))
              }}
            />
          )}
          {answer && !isClickable && <Text dimColor>{t.copy} /copy</Text>}
        </Box>
      </Box>
    )
  }).catch(($, e, next) => next(e))

  // Under each reply, the speed of the request that wrote it.
  on('ui.render', { component: 'AssistantMessage' }, async ($, e, next) => {
    const drawn = await next(e)
    if (!cfg.replySpeed || e.surface !== 'terminal' || e.props.isSummary) return drawn
    const id = e.requestId
    if (!drawnReplies.has(id)) {
      const tail = tailOf(e.props.text)
      drawnReplies.set(id, { at: await $.clock.now(), tail })
      if (unclaimed && tail && unclaimed.answer.endsWith(tail)) {
        claimedLate.set(id, unclaimed.speed)
        unclaimed = undefined
      }
    }
    const own = (await read($, replies))[id] ?? claimedLate.get(id)
    if (!own) return drawn
    const seg = speedSeg(own, cfg)
    const { Box, Text } = $.ui.resolve(e)
    return (
      <Box flexDirection="column">
        {drawn}
        <Box paddingLeft={2}>
          {seg.color ? <Text color={seg.color}>{seg.text}</Text> : <Text dimColor>{seg.text}</Text>}
        </Box>
      </Box>
    )
  }).catch(($, e, next) => next(e))

  on('ui.render', { component: 'PromptHint' }, async ($, e, next) => {
    const hint = await next(e)
    const s = await read($, snap)
    if (!s) return hint
    const { Box, Text } = $.ui.resolve(e)
    const l = layout(
      s,
      { ...cfg, lang: await read($, langNow) },
      await read($, account),
      await read($, activity),
      await read($, lastTurn),
      e.viewport?.columns,
      await read($, view),
      await read($, pace),
    )
    if (!l.context && l.limits.length === 0 && l.other.length === 0) return hint

    // Without colour only the glyphs tell a bar's cells apart, so a bar that has one kind takes blocks.
    const isPlain = !!(await $.env.get('NO_COLOR').catch(() => undefined))
    const style = isPlain && l.style === 'line' ? 'block' : l.style
    // The theme's quiet green: dark on a dark screen, pale on a light one. In light-ansi it
    // is the green of the used cells.
    const theme = await $.settings.read({ key: 'theme' }).catch(() => undefined)
    const spare = theme === 'light-ansi' ? 'diffAddedWord' : 'diffAdded'

    const gauge = (item: Item, f: Fit) => {
      const { forecast, note } = shownNotes(item, f)
      const isCalm = item.level === 'ok'
      return (
        <Text>
          <Text dimColor>{shownName(item, f)} </Text>
          {barPieces(item.percent, f.bar, style, item.even).map(p => {
            const isBlock = style === 'block'
            const empty = isBlock ? 'subtle' : 'inactive'
            const color = { used: COLOR[item.level], over: 'error', spare, empty }[p.kind]
            // Blocks are drawn as squares, as tall as the text: full blocks fill the row
            // and touch the bar above.
            return <Text color={color}>{isBlock && !isPlain ? '■'.repeat(p.text.length) : p.text}</Text>
          })}
          {f.bar > 0 && <Text> </Text>}
          {isCalm ? <Text>{item.percent}%</Text> : <Text color={COLOR[item.level]}>{item.percent}%</Text>}
          {forecast && <Text color={item.isSoon ? 'error' : 'warning'}> {forecast}</Text>}
          {forecast && note && <Text dimColor>{SEP}</Text>}
          {note && (
            <Text color={isCalm ? undefined : COLOR[item.level]} dimColor={isCalm}>
              {forecast ? '' : ' '}
              {note}
            </Text>
          )}
        </Text>
      )
    }
    const parts = (list: readonly Part[], lead: boolean) =>
      list.map((part, i) => (
        <Text>
          {(lead || i > 0) && <Text dimColor>{SEP}</Text>}
          {part.segs.map(seg =>
            seg.color ? <Text color={seg.color}>{seg.text}</Text> : <Text dimColor={seg.dim}>{seg.text}</Text>,
          )}
        </Text>
      ))

    return (
      <Box flexDirection="column">
        {hint}
        {l.context && (
          <Box flexWrap="wrap">
            {gauge(l.context, { isShort: false, notes: 'all', bar: l.ctxBar })}
            {parts(l.contextInfo, true)}
          </Box>
        )}
        {l.limits.length > 0 && (
          <Box flexWrap="wrap" columnGap={GAP.length}>
            {l.limits.map(item => gauge(item, l.fit))}
          </Box>
        )}
        {l.other.length > 0 && <Box flexWrap="wrap">{parts(l.other, false)}</Box>}
      </Box>
    )
  })
}
