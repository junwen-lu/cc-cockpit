import type { EngineInterface } from 'claude-code'

import { updateActivity } from './state'

const LEVELS = new Set(['low', 'medium', 'high', 'xhigh', 'max'])
const level = (v: unknown): string | undefined => (typeof v === 'string' && LEVELS.has(v) ? v : undefined)

/** The main loop's model id, as last read. */
export let modelId: string | undefined

export async function readModel($: EngineInterface): Promise<void> {
  modelId = await $.session.model().catch(() => undefined)
}

// The effort its last request ran at: /clear keeps it, and no setting has one chosen for this session only.
let ranAt: { model: string | undefined; effort: string | undefined } | undefined

async function pinnedEffort($: EngineInterface): Promise<string | undefined> {
  return level(await $.env.get('CLAUDE_CODE_EFFORT_LEVEL').catch(() => undefined))
}

/**
 * The effort the session will run at, before a request says: the
 * CLAUDE_CODE_EFFORT_LEVEL pin, else the level /effort saved for the model.
 * Undefined when neither says: the model's own default is not readable, and the
 * top-level `effortLevel` is not it (Opus 5.6 runs at medium with that at high).
 * The next request (turn.step) tells, as it does for a level chosen for this
 * session only.
 */
export async function savedEffort($: EngineInterface): Promise<string | undefined> {
  const pinned = await pinnedEffort($)
  if (pinned) return pinned
  const per = (await $.settings.read({ key: 'modelSettings' }).catch(() => undefined)) as
    | Record<string, { effortLevel?: unknown } | undefined>
    | undefined
  return level(modelId ? per?.[modelId]?.effortLevel : undefined)
}

/** As `savedEffort`, else what the model last ran at in this process. */
export async function expectedEffort($: EngineInterface): Promise<string | undefined> {
  return (await savedEffort($)) ?? (ranAt?.model === modelId ? ranAt?.effort : undefined)
}

export async function ultracodeOn($: EngineInterface): Promise<boolean> {
  return (await $.settings.read({ key: 'ultracode' }).catch(() => undefined)) === true
}

/** The effort the main thread runs at, as its request carries it (it follows /effort). */
export async function followEffort($: EngineInterface, carried: unknown): Promise<void> {
  const effort = carried === undefined ? undefined : String(carried)
  ranAt = { model: modelId, effort }
  // Ultracode is a setting, not an effort level: requests do not carry it.
  const ultracode = await ultracodeOn($)
  await updateActivity($, a =>
    a.effort === effort && !!a.ultracode === ultracode ? a : { ...a, effort, ultracode },
  )
}

/** After /effort: the level it named (unless the environment pins one), else what its picker saved. */
export async function chooseEffort($: EngineInterface, args: string): Promise<void> {
  ranAt = undefined
  const effort = (await pinnedEffort($)) ?? level(args.trim().toLowerCase()) ?? (await savedEffort($))
  const ultracode = await ultracodeOn($)
  await updateActivity($, a => ({ ...a, effort, ultracode }))
}
