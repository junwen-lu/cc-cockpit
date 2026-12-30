import type { EngineInterface } from 'claude-code'

import type { Repo } from '../types'
import { cfg, readActivity, updateActivity } from './state'

/** A repository's name: its remote's last part, as a folder may be called anything; else its folder's. */
export function repoName(remote: string | null, root: string): string {
  const last = (path: string) => path.replace(/[\\/]+$/, '').split(/[\\/:]/).at(-1) ?? ''
  return last((remote ?? '').replace(/\.git\/?$/, '')) || last(root)
}

/** The working copy the session is in, as Claude Code reads it; undefined in none. */
async function lookAt($: EngineInterface): Promise<Repo | undefined> {
  const path = await $.session.cwd()
  const copy = await $.vcs.detect({ path })
  if (!copy) return undefined
  const { vcs, root, remote, branch, revision } = copy
  const mainRoot = copy.mainRoot ?? root
  // Either may be unknown, as in a folder not trusted yet: its figures are left out.
  const status = await $.vcs.status({ path: root, vcs }).catch(() => undefined)
  const diff = await $.vcs.diff({ path: root, vcs, base: 'head', isStatOnly: true }).catch(() => undefined)
  const sum = (key: 'added' | 'removed') => diff?.files?.reduce((n, f) => n + f[key], 0) ?? 0
  return {
    name: repoName(remote, mainRoot),
    branch: branch ?? undefined,
    revision: revision ?? undefined,
    isWorktree: root !== mainRoot,
    changed: diff?.files?.length ?? status?.changes?.length ?? 0,
    added: sum('added'),
    removed: sum('removed'),
    conflicts: status?.changes?.filter(x => x.state === 'conflict').length ?? 0,
    // With no remote there is nowhere to push to.
    unpushed: remote === null ? 0 : (status?.unpublished ?? 0),
  }
}

let isLooking = false

/** Reads the repository again; not while a slow reading of a large one is under way. */
export async function followRepo($: EngineInterface): Promise<void> {
  if (!cfg.showRepo || isLooking) return
  isLooking = true
  try {
    const repo = await lookAt($)
    if (JSON.stringify((await readActivity($)).repo) !== JSON.stringify(repo)) await updateActivity($, a => ({ ...a, repo }))
  } finally {
    isLooking = false
  }
}
