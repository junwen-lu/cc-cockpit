import { atom, read, update } from 'claude-code'
import type { EngineInterface } from 'claude-code'

import type { Speed } from '../types'
import { cfg } from './state'

/** The speed of the request that wrote each reply on screen, by message id. */
const replies = atom({ plugin: 'cc-cockpit', key: 'replies' } as const, {} as Record<string, Speed>, { shape: 'replies-1' })
const REPLIES_KEEP = 500
// Under this many tokens the wait for the first one is most of the time.
const SPEED_MIN_TOKENS = 100

/**
 * Timed over the whole request, not from the first chunk: a response can
 * arrive buffered, all its chunks in the last few milliseconds.
 */
export const speedOf = (x: { tokens: number; ms: number }): Speed | undefined =>
  x.tokens > 0 && x.ms > 0
    ? { tps: Math.max(1, Math.round((x.tokens / x.ms) * 1000)), isShort: x.tokens < SPEED_MIN_TOKENS }
    : undefined

// How many requests of the latest turn wrote text. One that goes on with a turn whose
// line waits for subagents starts at one: its line covers both.
let replied: { turnId: string; replies: number } | undefined
let isWaitedFor = false

/** The turn under way leaves its line to its subagents' result. */
export const waitForAgents = (): void => void (isWaitedFor = true)

export function startReplies(turnId: string): void {
  replied = { turnId, replies: isWaitedFor ? 1 : 0 }
  isWaitedFor = false
}

// The replies drawn, and how the text ends of those drawn since the latest request was sent:
// only they can be its own, whatever an earlier one's text.
const seen = new Set<string>()
const drawnSince = new Map<string, string>()
// Speeds claimed while drawing, which may not write state: stored at the next request.
const claimedLate = new Map<string, Speed>()
// The latest request whose reply was not drawn by the time it finished.
let unclaimed: { answer: string; speed: Speed } | undefined

async function keepSpeeds($: EngineInterface, own: [string, Speed][]): Promise<void> {
  await update($, replies, all => Object.fromEntries([...Object.entries(all), ...own].slice(-REPLIES_KEEP)))
}

/** Before a request is sent. */
export async function expectReply($: EngineInterface): Promise<void> {
  unclaimed = undefined
  drawnSince.clear()
  if (claimedLate.size === 0) return
  const late = [...claimedLate]
  await keepSpeeds($, late)
  for (const [id] of late) claimedLate.delete(id)
}

/** Gives a finished request's speed to the reply it wrote, usually drawn just before the request ends. */
export async function timeReply(
  $: EngineInterface,
  turnId: string,
  request: { answer: string; isLast: boolean; tokens: number; ms: number },
): Promise<void> {
  const text = request.answer.trim()
  if (replied?.turnId !== turnId) replied = { turnId, replies: 0 }
  if (text) replied.replies++
  // A turn's only reply: the end line right under it has the speed already.
  const isOnly = request.isLast && replied.replies <= 1 && cfg.turnFooter
  const speed = isOnly ? undefined : speedOf(request)
  if (!speed || !text) return
  const id = [...drawnSince].reverse().find(([, tail]) => tail && text.endsWith(tail))?.[0]
  if (id) await keepSpeeds($, [[id, speed]])
  else unclaimed = { answer: text, speed }
}

/** Notes a reply as drawn; a request that ended before that is waiting for it. */
export function drawReply(id: string, text: string): void {
  if (seen.has(id)) return
  seen.add(id)
  const tail = text.trim().slice(-200)
  drawnSince.set(id, tail)
  if (unclaimed && tail && unclaimed.answer.endsWith(tail)) {
    claimedLate.set(id, unclaimed.speed)
    unclaimed = undefined
  }
}

/** The speed to draw under a reply: stored, or claimed while drawing and not stored yet. */
export async function speedUnder($: EngineInterface, id: string): Promise<Speed | undefined> {
  return (await read($, replies))[id] ?? claimedLate.get(id)
}
