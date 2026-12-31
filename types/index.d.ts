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

/** The working copy the session is in: what it is on, and what is not committed or pushed. */
export type Repo = {
  name: string
  /** Absent on none (a detached HEAD): `revision` says where it stands. */
  branch?: string
  revision?: string
  isWorktree: boolean
  /** Files changed since the last commit, untracked ones too, and their lines. */
  changed: number
  added: number
  removed: number
  conflicts: number
  /** Commits no remote has. */
  unpushed: number
}

/** Another session of the same user on this machine. */
export type Peer = {
  /** Its session id, else the short one. */
  id: string
  /** The short id `claude attach` takes; a background session's alone. */
  shortId?: string
  /** The name it goes by, else its folder's. */
  name: string
  folder: string
  /** Its process, while it has one; a terminal's is how its terminal is found. */
  pid?: number
  startedAt: number
  /** `waiting`: for its user, who has to answer before it goes on. `idle`: done, for the next prompt. */
  doing: 'waiting' | 'busy' | 'idle'
  /** What it waits for, in Claude Code's words, when it says. */
  waitingFor?: string
}

/** What the session has done, counted by the gauge. */
export type Activity = {
  turns: number
  tools: number
  agents: number
  model?: string
  /** The effort the main thread's last request carried; absent on a model without effort. */
  effort?: string
  /** Whether ultracode is on for the session (xhigh effort plus dynamic workflows). */
  ultracode?: boolean
  /** Input tokens summed over every response, subagents' included. */
  input: { fresh: number; cacheRead: number; cacheWrite: number }
  /** Tokens in the context before its first response, estimated. */
  estimate?: number
  /** Token count where auto-compaction runs; absent when it is off. */
  compactAt?: number
  /**
   * The window context is measured against, as /context measures it: the
   * compaction window (`autoCompactWindow`) when it is smaller than the model's.
   */
  window?: number
  /** Compactions of the main conversation this session. */
  compactions?: number
  repo?: Repo
  /** The other sessions; absent when they could not be listed. */
  peers?: Peer[]
}

/** Readings of each limit, by kind, for the run-out forecast: [time ms, percent]. */
export type Pace = Record<string, { resetsAt?: string; points: [number, number][] }>

/** Which rows show: all of them, the limits row alone, or none. */
export type View = 'full' | 'limits' | 'off'

/** What the last main turn took. */
export type Turn = {
  durationMs: number
  tools: number
  ctxDelta?: number
  tokens?: { input: number; output: number; cacheRead: number; cacheWrite: number }
}

/**
 * Output tokens a second, the wait for the first token included. `isShort`: so few
 * tokens that the wait is most of the time, so the figure says little.
 */
export type Speed = { tps: number; isShort?: boolean }

/** Tokens used: input the cache did not hold (fresh and written to it), and output. */
export type Used = { input: number; output: number }

/**
 * What most of a turn's cost went to: subagents (`percent` of it), a cache lost and
 * filled again (`tokens`, and why it was lost), a long conversation read back at every
 * request (`tokens` each), new input, or output.
 */
export type Why =
  | { kind: 'agents'; percent: number }
  | { kind: 'cache'; cause: 'expired' | 'model' | 'effort' | 'lost'; tokens: number }
  | { kind: 'context'; requests: number; tokens: number }
  | { kind: 'input'; tokens: number }
  | { kind: 'output' }

/**
 * A main-loop turn that ended, for its end line: what it cost, its speed (`isAverage`
 * when over several requests), the tokens it used, subagents' too, and its answer.
 * `line` is the end line drawn for it, when one was before the turn was recorded.
 */
export type Ended = { durationMs: number; line?: string; usd?: number; answer: string; isAverage?: boolean; used?: Used; why?: Why } & Partial<Speed>

declare module 'claude-code' {
  interface PluginState {
    'cc-cockpit': {
      snap: Shaped<Snapshot | null>
      account: Shaped<Account | null>
      activity: Shaped<Activity>
      turn: Shaped<Turn | null>
      view: View
      pace: Shaped<Pace>
      ended: Shaped<Ended[]>
      replies: Shaped<Record<string, Speed>>
      /** `Lang` in hooks/i18n.ts, spelled out: this file may import nothing. */
      lang: 'en' | 'zh'
      copied: string | null
    }
  }
}
