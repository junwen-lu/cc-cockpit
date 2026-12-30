import type { Why } from '../types'

/** A request's tokens, as the API reports them. */
export type RequestUsage = {
  model: string
  input_tokens: number
  output_tokens: number
  cache_creation_input_tokens: number
  cache_read_input_tokens: number
  ephemeral_1h_input_tokens?: number
}

/**
 * Where the main thread's cost of a turn went, in the price of one input token,
 * and the counts that say it in words.
 */
export type Spend = {
  /** Caching again what the cache had held. */
  cache: number
  /** Input new to the conversation. */
  input: number
  /** Reading the conversation back from the cache at every request. */
  context: number
  output: number
  requests: number
  lostTokens: number
  inputTokens: number
  readTokens: number
  cause?: Extract<Why, { kind: 'cache' }>['cause']
}

export const NO_SPEND: Spend = { cache: 0, input: 0, context: 0, output: 0, requests: 0, lostTokens: 0, inputTokens: 0, readTokens: 0 }

/**
 * What a token read from the cache costs, against one of new input. The other
 * ratios are the same on every model (writes 1.25 for five minutes and 2 for an
 * hour, output 5); this one fell with newer models. A model not known here
 * counts as an older one.
 */
export function readRate(model: string): number {
  const m = /claude-([a-z]+)-(\d+)(?:-(\d{1,2})(?!\d))?/.exec(model)
  const version = m ? Number(m[2]) + Number(m[3] ?? 0) / 10 : 0
  if ((m?.[1] === 'fable' || m?.[1] === 'mythos') && version >= 5.1) return 0.025
  if ((m?.[1] === 'opus' || m?.[1] === 'sonnet') && version >= 5.5) return 0.05
  return 0.1
}

/** The input a request carried in all: the size of the conversation it sent. */
export const sizeOf = (u: RequestUsage): number =>
  (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0) + (u.cache_read_input_tokens || 0)

/**
 * Tokens of the request before, `held` in all, that this one had to send anew. None
 * when the conversation got shorter (cleared, compacted), or when the
 * part is small: the end of a conversation is often cached again.
 */
export function lostTokens(u: RequestUsage, held: number): number {
  const size = sizeOf(u)
  if (size < held * 0.9) return 0
  const lost = Math.min(held, size) - (u.cache_read_input_tokens || 0)
  return lost >= held * 0.2 ? Math.max(0, lost) : 0
}

/** `spend` with one more request of the main thread, `lost` of whose input the cache had held. */
export function addRequest(spend: Spend, u: RequestUsage, lost: number, causes: readonly string[] = []): Spend {
  const written = u.cache_creation_input_tokens || 0
  const hour = Math.min(written, u.ephemeral_1h_input_tokens || 0)
  const fresh = written + (u.input_tokens || 0)
  const price = (written - hour) * 1.25 + hour * 2 + (u.input_tokens || 0)
  const again = Math.min(lost, fresh)
  const cache = fresh > 0 ? (price * again) / fresh : 0
  const read = u.cache_read_input_tokens || 0
  return {
    cache: spend.cache + cache,
    input: spend.input + price - cache,
    context: spend.context + read * readRate(u.model),
    output: spend.output + (u.output_tokens || 0) * 5,
    requests: spend.requests + 1,
    lostTokens: spend.lostTokens + again,
    inputTokens: spend.inputTokens + fresh - again,
    readTokens: spend.readTokens + read,
    cause: again > 0 ? causeOf(causes) : spend.cause,
  }
}

/** What was spent after `from`, an earlier reading of the same tally. */
export const spendSince = (now: Spend, from: Spend): Spend => ({
  cache: now.cache - from.cache,
  input: now.input - from.input,
  context: now.context - from.context,
  output: now.output - from.output,
  requests: now.requests - from.requests,
  lostTokens: now.lostTokens - from.lostTokens,
  inputTokens: now.inputTokens - from.inputTokens,
  readTokens: now.readTokens - from.readTokens,
  cause: now.cause,
})

function causeOf(causes: readonly string[]): Spend['cause'] {
  if (causes.includes('model_changed')) return 'model'
  if (causes.includes('effort_changed')) return 'effort'
  return causes.some(c => c.startsWith('ttl_expired')) ? 'expired' : 'lost'
}

/** Under this share of the turn's cost, a part does not explain it. */
const MAIN_SHARE = 0.4

/**
 * Why a turn cost what it did. What the person can act on (a lost cache, subagents)
 * comes first and shows from `costWarn`; the rest, the plain price of long work, from
 * `costCritical`. None when no part stands out.
 */
export function whyOf(
  usd: number,
  agentUsd: number,
  spend: Spend,
  c: { costWarn: number; costCritical: number },
): Why | undefined {
  if (usd <= 0 || usd < c.costWarn) return undefined
  const agents = Math.min(1, Math.max(0, agentUsd) / usd)
  const units = spend.cache + spend.input + spend.context + spend.output
  const share = (part: number) => (units > 0 ? (part / units) * (1 - agents) : 0)
  const most = (parts: [number, Why][]): Why | undefined => {
    const [part, why] = parts.reduce((a, b) => (b[0] > a[0] ? b : a))
    return part >= MAIN_SHARE ? why : undefined
  }
  const each = Math.round(spend.readTokens / Math.max(1, spend.requests))
  return (
    most([
      [agents, { kind: 'agents', percent: Math.round(agents * 100) }],
      [share(spend.cache), { kind: 'cache', cause: spend.cause ?? 'lost', tokens: spend.lostTokens }],
    ]) ??
    (usd < c.costCritical
      ? undefined
      : most([
          [share(spend.context), { kind: 'context', requests: spend.requests, tokens: each }],
          [share(spend.input), { kind: 'input', tokens: spend.inputTokens }],
          [share(spend.output), { kind: 'output' }],
        ]))
  )
}
