import { atom, read, update } from 'claude-code'
import type { EngineInterface } from 'claude-code'

import type { Account, Activity, Snapshot, Turn, View } from '../types'
import { DEFAULTS, type Config } from './config'
import type { Lang } from './i18n'

// What more than one file reads or writes of the session's state; a drawing that reads it
// draws again when it is written. Claude Code lists the state a module uses, which it can
// only where the atom is a const of the same file: hence a function for each use. Bump a tag
// when its type's fields change: it declines what an older version stored, which outlives a
// reload.
const snap = atom({ plugin: 'cc-cockpit', key: 'snap' } as const, null, { shape: 'snap-2' })
const account = atom({ plugin: 'cc-cockpit', key: 'account' } as const, null, { shape: 'account-1' })
const activity = atom(
  { plugin: 'cc-cockpit', key: 'activity' } as const,
  { turns: 0, tools: 0, agents: 0, input: { fresh: 0, cacheRead: 0, cacheWrite: 0 } },
  { shape: 'activity-2' },
)
const lastTurn = atom({ plugin: 'cc-cockpit', key: 'turn' } as const, null, { shape: 'turn-2' })
const view = atom({ plugin: 'cc-cockpit', key: 'view' } as const, 'full' as View)
const lang = atom({ plugin: 'cc-cockpit', key: 'lang' } as const, 'en' as Lang)

/** The latest reading; none until the session is open. */
export async function readSnap($: EngineInterface): Promise<Snapshot | null> {
  return read($, snap)
}
export async function writeSnap($: EngineInterface, s: Snapshot): Promise<void> {
  await update($, snap, () => s)
}

export async function readAccount($: EngineInterface): Promise<Account | null> {
  return read($, account)
}
export async function writeAccount($: EngineInterface, a: Account | null): Promise<void> {
  await update($, account, () => a)
}

export async function readActivity($: EngineInterface): Promise<Activity> {
  return read($, activity)
}
export async function updateActivity($: EngineInterface, change: (a: Activity) => Activity): Promise<void> {
  await update($, activity, change)
}

export async function readLastTurn($: EngineInterface): Promise<Turn | null> {
  return read($, lastTurn)
}
export async function writeLastTurn($: EngineInterface, turn: Turn): Promise<void> {
  await update($, lastTurn, () => turn)
}

export async function readView($: EngineInterface): Promise<View> {
  return read($, view)
}
export async function writeView($: EngineInterface, v: View): Promise<void> {
  await update($, view, () => v)
}

/** The language drawn now; a drawing reads it, so a switch redraws. */
export async function readLang($: EngineInterface): Promise<Lang> {
  return read($, lang)
}
export async function writeLang($: EngineInterface, l: Lang): Promise<void> {
  await update($, lang, () => l)
}

// Keys of the plugin's store, which outlives the session; the history's are in history.ts.
export const VIEW_KEY = 'view'
export const LANG_KEY = 'lang'
export const ACCOUNT_KEY = 'account'

/** The settings, with the language in use. */
export let cfg: Config = DEFAULTS
export const configure = (next: Config): void => void (cfg = next)
