import type { EngineInterface } from 'claude-code'

import type { Peer } from '../types'
import { projectNames } from './history'
import { elapsed, STRINGS, type Lang } from './i18n'
import { cfg, readActivity, updateActivity } from './state'
import { cut, table } from './text'

/** On one line, whatever a session was named. */
const oneLine = (v: unknown): string => (typeof v === 'string' ? v.replace(/[\s\p{Cc}]+/gu, ' ').trim() : '')

/**
 * What a session is doing. A background one says so in `state`, which outlives its process
 * and tells a pause in its work from the end of it; any other in `status` alone. Undefined
 * for one that failed or was stopped, and for a word not known here.
 */
function doingOf(status: unknown, state: unknown): Peer['doing'] | undefined {
  if (status === 'waiting' || state === 'blocked') return 'waiting'
  if (state === 'working' || (state === undefined && status === 'busy')) return 'busy'
  if (state === 'done' || (state === undefined && status === 'idle')) return 'idle'
  return undefined
}

const ORDER: Record<Peer['doing'], number> = { waiting: 0, busy: 1, idle: 2 }

/** The sessions in what `claude agents --json` prints, but for this one (`own`): those waiting first, the latest of each first. */
export function readPeers(text: string, own: string): Peer[] {
  const all: unknown = JSON.parse(text)
  if (!Array.isArray(all)) throw new Error('not a list of sessions')
  const peers: Peer[] = []
  for (const x of all as Record<string, unknown>[]) {
    const doing = doingOf(x.status, x.state)
    const shortId = oneLine(x.id)
    const id = oneLine(x.sessionId) || shortId
    if (!doing || !id || id === own) continue
    const folder = oneLine(x.cwd)
    peers.push({
      id,
      ...(shortId && { shortId }),
      name: oneLine(x.name) || (projectNames([folder]).get(folder) ?? id),
      folder,
      ...(typeof x.pid === 'number' && Number.isInteger(x.pid) && x.pid > 0 && { pid: x.pid }),
      startedAt: typeof x.startedAt === 'number' ? x.startedAt : 0,
      doing,
      ...(doing === 'waiting' && typeof x.waitingFor === 'string' && { waitingFor: x.waitingFor }),
    })
  }
  return peers.sort((a, b) => ORDER[a.doing] - ORDER[b.doing] || b.startedAt - a.startedAt)
}

/** How long after its start a session with no process still counts under the prompt. */
const LEFT_AFTER_MS = 7 * 86_400_000

/**
 * Whether a session was left behind: its process is gone, it is not at work, and it started
 * over a week ago. Claude Code keeps one in the background as it last was, so one that asked
 * something months ago would be waiting for ever. Its start is all the list tells of its age.
 */
export function isLeftBehind(p: Peer, now: number): boolean {
  return p.pid === undefined && p.doing !== 'busy' && p.startedAt > 0 && now - p.startedAt > LEFT_AFTER_MS
}

/** The other sessions, as Claude Code's own command lists them; rejects when it is not on the PATH. */
export async function listPeers($: EngineInterface): Promise<Peer[]> {
  const ran = await $.process.run(['claude', 'agents', '--json'], { timeoutMs: 10_000 })
  if (ran.exitCode !== 0) throw new Error(`claude agents: exit ${ran.exitCode}`)
  return readPeers(ran.stdout, await $.session.id())
}

let isListing = false
/** Those waiting at the last reading; undefined before the first, which has no news. */
let waiting: ReadonlySet<string> | undefined

/** Lists the other sessions again, but for those left behind, and warns of one that has started to wait. */
export async function followPeers($: EngineInterface): Promise<void> {
  if (!cfg.showOtherSessions || isListing) return
  isListing = true
  try {
    // Nobody is looking at a `claude -p` run.
    if ((await $.session.surfaces()).length === 0) return
    const at = await $.clock.now()
    const peers = (await listPeers($).catch(() => undefined))?.filter(p => !isLeftBehind(p, at))
    if (JSON.stringify((await readActivity($)).peers) !== JSON.stringify(peers)) await updateActivity($, a => ({ ...a, peers }))
    if (!peers) return
    const now = peers.filter(p => p.doing === 'waiting')
    const before = waiting
    waiting = new Set(now.map(p => p.id))
    if (!before || !cfg.toasts) return
    const t = STRINGS[cfg.lang].peers
    for (const p of now) if (!before.has(p.id)) $.ui.toast(t.warn(cut(p.name, 40), t.reasons[p.waitingFor ?? ''] ?? ''))
  } finally {
    isListing = false
  }
}

/** The `/gauge-sessions` report; where this session can go to another, each with the number that names it. */
export function peersText(peers: readonly Peer[], now: number, lang: Lang, canGo = false): string {
  const t = STRINGS[lang].peers
  if (peers.length === 0) return t.none
  const folders = projectNames([...new Set(peers.map(p => p.folder))])
  const rows = peers.map((p, i) => [
    ...(canGo ? [String(i + 1)] : []),
    t.doing[p.doing] + (t.reasons[p.waitingFor ?? ''] ?? ''),
    cut(p.name, 40),
    folders.get(p.folder) ?? '',
    p.startedAt > 0 ? t.open(elapsed(now - p.startedAt, lang)) : '',
    p.shortId ? t.background(p.shortId) : '',
  ])
  const notes = [...(canGo ? [t.howToGo] : []), ...(peers.some(p => p.shortId) ? [t.howTo] : [])]
  return [t.title, '```', ...table(rows, canGo ? [0] : []), '```', ...notes.flatMap(x => ['', x])].join('\n')
}
