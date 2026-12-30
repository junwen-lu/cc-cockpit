/** One rate-limit window as the gauge shows it. */
export type Limit = { kind: string; percent: number; resetsAt?: string; label?: string }

/** Limits read from the account's usage endpoint, at `at` (epoch ms). */
export type Account = {
  at: number
  /** Per-model weekly limits the subscription has (such as Fable). */
  models: Limit[]
  /** The 5-hour and 7-day windows, used until the engine reports its own. */
  windows: Limit[]
}

/** The figures the gauge draws, taken at `at` (epoch milliseconds). */
export type Snapshot = {
  at: number
  startedAt: number
  ctx?: number
  ctxTokens?: number
  ctxWindow: number
  limits: Limit[]
  cache?: { isWarm: boolean; expiresAt?: number; ttl: string }
  usd?: number
  hasUnknownPrice?: boolean
}

/** What the session has done, counted by the gauge. */
export type Activity = {
  turns: number
  tools: number
  agents: number
  model?: string
  /** The effort the main thread's last request carried; absent on a model without effort. */
  effort?: string
  /** Output tokens a second over the latest turn's requests, waiting for the first token included. */
  tps?: number
  /** Whether ultracode is on for the session (xhigh effort plus dynamic workflows). */
  ultracode?: boolean
  /** Input tokens summed over every response, subagents' included. */
  input: { fresh: number; cacheRead: number; cacheWrite: number }
  /** Token count where auto-compaction runs; absent when it is off. */
  compactAt?: number
  /**
   * The window context is measured against, as /context measures it: the
   * compaction window (`autoCompactWindow`) when it is smaller than the model's.
   */
  window?: number
  /** Compactions of the main conversation this session. */
  compactions?: number
}

/** What the last main turn took. */
/** Readings of each limit, by kind, for the run-out forecast: [time ms, percent]. */
export type Pace = Record<string, { resetsAt?: string; points: [number, number][] }>

/** Which rows show: all of them, the limits row alone, or none. */
export type View = 'full' | 'limits' | 'off'

export type Turn = {
  durationMs: number
  tools: number
  ctxDelta?: number
  usdDelta?: number
  /** Each limit's change in points, by its label. */
  limits: { label: string; delta: number }[]
  tokens?: { input: number; output: number; cacheRead: number; cacheWrite: number }
}

/** A main-loop turn that ended, for its end line: what it cost and its answer. */
export type Ended = { durationMs: number; usd?: number; answer: string }

declare module 'claude-code' {
  interface PluginState {
    'usage-gauge': {
      snap: Shaped<Snapshot | null>
      account: Shaped<Account | null>
      activity: Shaped<Activity>
      turn: Shaped<Turn | null>
      view: View
      pace: Shaped<Pace>
      ended: Shaped<Ended[]>
      lang: 'zh' | 'en'
      copied: number | null
    }
  }
}
