import { atom, read, update } from 'claude-code'
import type { EngineInterface, SessionUsage } from 'claude-code'

import type { Ended, Used } from '../types'
import type { Usage } from './figures'
import { speedOf } from './speed'
import { cfg, readActivity, readSnap, writeLastTurn } from './state'
import { addRequest, lostTokens, NO_SPEND, sizeOf, spendSince, whyOf, type RequestUsage, type Spend } from './why'

/** The latest main-loop turns, newest last, for their end lines. */
const ended = atom({ plugin: 'cc-cockpit', key: 'ended' } as const, [] as Ended[], { shape: 'ended-1' })
const ENDED_KEEP = 200
const STARTS_KEEP = 50

/**
 * What the session has run up since this mod loaded, only ever growing, so that any
 * stretch of it is one reading less another: all tokens, the subagents' cost, where the
 * main thread's went, and its requests' output and time, for the speed.
 */
type Tally = { used: Used; agentUsd: number; spend: Spend; timed: { tokens: number; ms: number; requests: number } }
let tally: Tally = { used: { input: 0, output: 0 }, agentUsd: 0, spend: NO_SPEND, timed: { tokens: 0, ms: 0, requests: 0 } }

/** Counts a request's tokens, whoever sent it. */
export function countTokens(u: RequestUsage | null): void {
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

// Each subagent's cost so far: the engine drops it from its list once it is done. All are
// kept, a few bytes each: one forgotten here and listed still would be counted twice.
const agentCosts = new Map<string, number>()

export async function countAgentUsd($: EngineInterface): Promise<void> {
  for (const { id, cost } of await $.agent.list()) {
    const before = agentCosts.get(id) ?? 0
    if (!cost || cost.usd <= before) continue
    tally = { ...tally, agentUsd: tally.agentUsd + cost.usd - before }
    agentCosts.set(id, cost.usd)
  }
}

/** The size of the main thread's last request, which the cache holds, and its message count. */
let held: { tokens: number; messages: number } | undefined

/** What the cache holds of the conversation a request of `messages` messages is about to send. */
export async function heldFor($: EngineInterface, messages: number): Promise<number> {
  if (!held) return (await readSnap($))?.ctxTokens ?? 0
  // Fewer messages than before: another conversation (cleared, compacted, rewound).
  return messages < held.messages ? 0 : held.tokens
}

/** Counts where the cost of a request of the main thread went, `had` of whose input the cache held before. */
export async function countRequest($: EngineInterface, u: RequestUsage, had: number, messages: number): Promise<void> {
  held = { tokens: sizeOf(u), messages }
  const lost = lostTokens(u, had)
  const causes = lost > 0 ? (await $.session.usage()).promptCache?.lastMissCauses : undefined
  tally = { ...tally, spend: addRequest(tally.spend, u, lost, causes) }
}

export function countTime(tokens: number, ms: number): void {
  const { timed } = tally
  tally = { ...tally, timed: { tokens: timed.tokens + tokens, ms: timed.ms + ms, requests: timed.requests + 1 } }
}

/** When a main-loop turn began, and the session's cost and tally then. */
type Start = { at: number; usd?: number; tally: Tally }
/**
 * The latest turns' starts. An end line closes the time it gives, not always one turn:
 * after a turn that left subagents working, the line under their result counts from
 * that turn's start.
 */
const starts: Start[] = []

/**
 * The main loop's turn under way, and the end line drawn for it, which comes just
 * before `turn.complete`. From `turn.start`, not the prompt: one typed during a turn
 * joins that turn, and a turn can start without one.
 */
let running: { turnId: string; start: Start; line?: { id: string; durationMs: number; start: Start } } | undefined

export const isRunning = (): boolean => running !== undefined

// The figures when the turn began, for the last turn's deltas.
let base: { ctxTokens?: number; tools: number } | undefined

/** A main-loop turn starts, the session having cost `usd`. */
export async function startTurn($: EngineInterface, turnId: string, usd: number | undefined): Promise<void> {
  const start = { at: await $.clock.now(), usd, tally }
  running = { turnId, start }
  starts.push(start)
  if (starts.length > STARTS_KEEP) starts.shift()
  base = { ctxTokens: (await readSnap($))?.ctxTokens, tools: (await readActivity($)).tools }
}

// End lines of turns this mod did not see: never the turn under way's.
const strangers = new Set<string>()

/** The turn an end line closes: the one it was drawn for, the one just ending, or the only one of its length. */
export async function turnOf($: EngineInterface, id: string, durationMs: number): Promise<Ended | undefined> {
  const list = await read($, ended)
  const own = list.findLast(x => x.line === id)
  if (own) return own
  const now = strangers.has(id) ? undefined : await turnNow($, id, durationMs)
  if (!now) strangers.add(id)
  return now ?? onlyOfLength(list, durationMs)
}

/**
 * The only ended turn of exactly this length, for an end line no turn was
 * recorded with. None when two could be: a wrong figure is worse than none.
 */
function onlyOfLength(list: readonly Ended[], ms: number): Ended | undefined {
  const same = list.filter(x => x.durationMs === ms)
  return same.length === 1 ? same[0] : undefined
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

type Done = { turnId: string; durationMs: number; answer: string }

/** Records the main-loop turn that ended, for its end line, at the session's figures `u`. */
export async function endTurn($: EngineInterface, e: Done, u: SessionUsage): Promise<void> {
  const own = running?.turnId === e.turnId ? running : undefined
  // The line drawn for it: of its very length, or reaching back to an earlier turn.
  const isIts = own?.line && (own.line.durationMs === e.durationMs || own.line.start !== own.start)
  const line = isIts ? own.line : undefined
  const start = line?.start ?? own?.start
  running = undefined
  const figures = start && (await figuresSince($, start, u))
  const turn: Ended = { durationMs: line?.durationMs ?? e.durationMs, line: line?.id, answer: e.answer, ...figures }
  await update($, ended, list => [...list, turn].slice(-ENDED_KEEP))
}

/** What the turn that ended added, for the gauge. */
export async function keepLastTurn($: EngineInterface, durationMs: number, usage: RequestUsage | undefined): Promise<void> {
  const from = base
  base = undefined
  const ctxTokens = (await readSnap($))?.ctxTokens
  const { tools } = await readActivity($)
  await writeLastTurn($, {
    durationMs,
    tools: tools - (from?.tools ?? tools),
    ctxDelta: from?.ctxTokens !== undefined && ctxTokens !== undefined ? ctxTokens - from.ctxTokens : undefined,
    tokens: usage && {
      input: usage.input_tokens,
      output: usage.output_tokens,
      cacheRead: usage.cache_read_input_tokens,
      cacheWrite: usage.cache_creation_input_tokens,
    },
  })
}
