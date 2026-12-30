import type { On } from 'claude-code'
import { expect, test, type Engine } from 'claude-code/testing'

import type { Repo } from '../types'
import { DEFAULTS, type Config } from './config'
import { snapshot } from './figures'
import { layout, layoutText } from './layout'
import { repoName } from './repo'

const NOW = Date.parse('2026-12-30T10:00:00Z')
const clean: Repo = { name: 'my-app', branch: 'main', isWorktree: false, changed: 0, added: 0, removed: 0, conflicts: 0, unpushed: 0 }

test('a repository goes by its remote, else its folder', async () => {
  expect(repoName('https://github.com/me/my-app.git', '/code/folder')).toBe('my-app')
  expect(repoName('git@github.com:my-app.git', '/code/folder')).toBe('my-app')
  expect(repoName('https://example.com/me/my-app/', '/code/folder')).toBe('my-app')
  expect(repoName(null, '/code/folder')).toBe('folder')
  expect(repoName(null, 'C:\\code\\folder')).toBe('folder')
})

test('the repository line: what is there, and only that', async () => {
  const s = snapshot({ context: { window: 400_000 }, rateLimits: [] }, NOW, NOW)
  const line = (repo: Repo, c: Partial<Config> = {}, columns = 200) => {
    const act = { turns: 0, tools: 0, agents: 0, input: { fresh: 0, cacheRead: 0, cacheWrite: 0 }, repo }
    return layoutText(layout(s, { ...DEFAULTS, showSession: false, ...c }, null, act, null, columns))[0]
  }
  const busy = { ...clean, branch: 'feat/x', isWorktree: true, changed: 3, added: 120, removed: 4, conflicts: 1, unpushed: 2 }
  expect(line(clean)).toBe('Repo my-app · main')
  expect(line(busy)).toBe('Repo my-app · feat/x · worktree · 1 conflict · 3 files changed +120 -4 · 2 unpushed')
  expect(line(busy, { lang: 'zh' })).toBe('仓库 my-app · feat/x · 工作树 · 1 个冲突 · 已改 3 个文件 +120 -4 · 未推送 2 个提交')
  expect(line({ ...clean, branch: undefined, revision: '336cf64859b1' })).toBe('Repo my-app · detached 336cf64')
  // Narrow, the branch stays longest.
  expect(line(busy, {}, 34)).toBe('feat/x · 1 conflict')
  expect(line({ ...clean, branch: 'b'.repeat(60) })).toBe(`Repo my-app · ${'b'.repeat(39)}…`)
  expect(line(clean, { showRepo: false })).toBeUndefined()
})

/** What a session draws whose folder is in `copy`, a repository whose changes are known or not. */
async function drawnFor($: Engine, on: On, copy: object | null, isKnown: boolean): Promise<string> {
  on('clock.now', () => ({ value: NOW }))
  on('clock.after', () => ({ value: undefined }))
  on('clock.every', () => ({ value: undefined }) as never)
  on('command.register', () => ({ value: undefined }) as never)
  on('ui.status', () => ({ value: undefined }) as never)
  on('ui.toast', () => ({ value: undefined }))
  on('env.get', () => ({ value: undefined }) as never)
  on('settings.read', () => ({ value: {} }))
  on('store.get', () => ({ value: undefined, version: 0 }) as never)
  on('store.set', () => ({ value: { isSet: false, version: 0 } }))
  on('session.model', () => ({ value: 'claude-opus-5-6' }) as never)
  on('session.cwd', () => ({ value: '/code/folder/src' }))
  on('session.usage', () => ({ value: { context: { window: 400_000 }, rateLimits: [], startedAt: NOW } }) as never)
  on('vcs.detect', () => copy as never)
  on('vcs.status', () => (isKnown ? { changes: [{ path: 'a', state: 'modified' }], unpublished: 2 } : { unknown: 'not trusted' }) as never)
  on('vcs.diff', () => (isKnown ? { base: 'HEAD', files: [{ path: 'a', renamedFrom: null, added: 7, removed: 1, isBinary: false, isUntracked: false }] } : { unknown: 'not trusted' }) as never)
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  await $.session.start({ source: 'startup', cwd: '/code/folder/src' } as never)
  const ui = await $.ui.mount({ plugin: 'cc-cockpit', surface: 'terminal', component: 'PromptHint', props: { isDraft: false, isWorking: false, hint: '' } } as never)
  const drawn = JSON.stringify(await ui.find({ type: 'Box' }))
  await ui.unmount()
  return drawn
}

const copy = { vcs: 'git', root: '/code/folder', mainRoot: '/code/folder', revision: '336cf64859b1', branch: 'main', defaultBranch: 'main', remote: 'https://github.com/me/my-app.git' }

test('a session shows the repository it is in', async ($, on) => {
  const drawn = await drawnFor($, on, copy, true)
  for (const text of ['Repo my-app', 'main', '1 file changed', '+7', '-1', '2 unpushed']) expect(drawn).toContain(text)
})

test('what cannot be read of a repository is left out', async ($, on) => {
  const drawn = await drawnFor($, on, copy, false)
  expect(drawn).toContain('Repo my-app')
  expect(drawn).not.toContain('changed')
  expect(drawn).not.toContain('unpushed')
})

test('with no remote no commit waits to be pushed', async ($, on) => {
  const drawn = await drawnFor($, on, { ...copy, remote: null }, true)
  expect(drawn).toContain('Repo folder')
  expect(drawn).toContain('1 file changed')
  expect(drawn).not.toContain('unpushed')
})

test('no repository, no line', async ($, on) => {
  const drawn = await drawnFor($, on, null, true)
  expect(drawn).toContain('Session')
  expect(drawn).not.toContain('Repo')
})
