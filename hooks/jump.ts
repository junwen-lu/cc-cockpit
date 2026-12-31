import type { EngineInterface } from 'claude-code'

import type { Peer } from '../types'
import { STRINGS, type Lang } from './i18n'
import { cfg } from './state'

/**
 * How this session can bring another one's terminal forward: the command the user set,
 * tmux from inside tmux, or iTerm2 from inside iTerm2. No terminal can be told to by a
 * program it runs, but through a way of its own, and many have none.
 */
export type Way = 'command' | 'tmux' | 'iterm'

/** The way from a session with this command set, in this terminal; undefined where there is none. */
export function wayFrom(command: string, here: { tmux?: string; termProgram?: string }): Way | undefined {
  if (command.trim()) return 'command'
  if (here.tmux) return 'tmux'
  // Not LC_TERMINAL: that one follows a login to another machine, where iTerm2 is not.
  if (here.termProgram === 'iTerm.app') return 'iterm'
  return undefined
}

/** A command line as its arguments: cut at spaces, but for those inside single or double quotes. No shell reads it. */
export function splitCommand(text: string): string[] {
  const args: string[] = []
  let arg: string | undefined
  let quote = ''
  for (const ch of text) {
    if (quote) {
      if (ch === quote) quote = ''
      else arg = (arg ?? '') + ch
    } else if (ch === '"' || ch === "'") {
      quote = ch
      arg ??= ''
    } else if (/\s/.test(ch)) {
      if (arg !== undefined) args.push(arg)
      arg = undefined
    } else {
      arg = (arg ?? '') + ch
    }
  }
  if (arg !== undefined) args.push(arg)
  return args
}

/** Where a session's terminal is: the device it is on, its process and its id. */
export type Place = { tty?: string; pid: number; id: string }

/**
 * The user's command for one session: `{tty}`, `{pid}` and `{id}` filled in after the cut,
 * so each stays inside its argument. Nothing a session or a repository can name is filled
 * in: a device path, a number, and an id cut down to letters, digits, `-` and `_`.
 */
export function commandFor(command: string, to: Place): string[] {
  const values: Record<string, string> = { tty: to.tty ?? '', pid: String(to.pid), id: to.id.replace(/[^\w-]/g, '') }
  return splitCommand(command).map(arg => arg.replace(/\{(tty|pid|id)\}/g, (_, name: string) => values[name] ?? ''))
}

/** A process's terminal device as `ps -o tty=` prints it ("ttys003", "pts/4"), as a path; undefined for one with none ("??"). */
export function devicePath(printed: string): string | undefined {
  const name = printed.trim()
  return /^\w[\w/]*$/.test(name) ? `/dev/${name}` : undefined
}

/** What `tmux list-panes` is asked to print, a pane a line. */
export const PANES = '#{pane_tty} #{pane_id}'

/** The pane on a terminal device, in what tmux printed. */
export function paneOn(listed: string, tty: string): string | undefined {
  for (const line of listed.split('\n')) {
    const [device, pane] = line.trim().split(' ')
    if (device === tty && pane !== undefined && /^%\d+$/.test(pane)) return pane
  }
  return undefined
}

/** Selects the iTerm2 session on the device given, with its tab and window, and says `found`. */
export const ITERM = `on run argv
  set wanted to item 1 of argv
  tell application "iTerm2"
    repeat with w in windows
      repeat with t in tabs of w
        repeat with s in sessions of t
          if (tty of s) is wanted then
            select w
            select t
            select s
            activate
            return "found"
          end if
        end repeat
      end repeat
    end repeat
  end tell
  return ""
end run`

/**
 * The session `arg` names: by its place in the list, from 1, else by a part of its name,
 * any case, when one session alone has it, or by the whole of it.
 */
export function pickPeer(peers: readonly Peer[], arg: string): Peer | undefined {
  const want = arg.trim().toLowerCase()
  if (want === '') return undefined
  if (/^\d+$/.test(want)) return peers[Number(want) - 1]
  const named = peers.filter(p => p.name.toLowerCase().includes(want))
  return named.length === 1 ? named[0] : named.find(p => p.name.toLowerCase() === want)
}

/**
 * Whether the terminal of a session came forward, else why not: no way from this terminal,
 * the session has none (in the background, or its process is gone), it is not where this
 * way looks, or the command failed.
 */
export type Went = { isThere: true } | { isThere: false; why: 'no-way' | 'no-terminal' | 'not-found' | 'failed'; detail?: string }

/** What going to a session came to, in words. */
export function wentText(went: Went, to: Pick<Peer, 'name' | 'shortId'>, lang: Lang): string {
  const t = STRINGS[lang].peers
  if (went.isThere) return t.went(to.name)
  if (went.why === 'no-way') return t.noWay
  if (went.why === 'no-terminal') return t.noTerminal(to.name, to.shortId)
  return went.why === 'not-found' ? t.notFound(to.name) : t.notGone(to.name, went.detail ?? '')
}

const firstLine = (text: string): string => text.trim().split('\n')[0]?.slice(0, 120) ?? ''

/** The way from this session. */
export async function wayHere($: EngineInterface): Promise<Way | undefined> {
  return wayFrom(cfg.jumpCommand, { tmux: await $.env.get('TMUX'), termProgram: await $.env.get('TERM_PROGRAM') })
}

/** The terminal device a process is on; undefined when it has none, or where `ps` cannot say. */
async function deviceOf($: EngineInterface, pid: number): Promise<string | undefined> {
  const ran = await $.process.run(['ps', '-o', 'tty=', '-p', String(pid)], { timeoutMs: 5000 }).catch(() => undefined)
  return ran?.exitCode === 0 ? devicePath(ran.stdout) : undefined
}

/**
 * Brings the terminal of another session forward: its tab and window, or its pane. Only
 * that: nothing is typed there, and nothing of it is read.
 */
export async function goTo($: EngineInterface, to: Peer): Promise<Went> {
  const way = await wayHere($)
  if (!way) return { isThere: false, why: 'no-way' }
  if (to.pid === undefined) return { isThere: false, why: 'no-terminal' }
  const needsDevice = way !== 'command' || cfg.jumpCommand.includes('{tty}')
  const tty = needsDevice ? await deviceOf($, to.pid) : undefined
  if (needsDevice && tty === undefined) return { isThere: false, why: 'no-terminal' }
  try {
    if (way === 'command') {
      const ran = await $.process.run(commandFor(cfg.jumpCommand, { tty, pid: to.pid, id: to.id }), { timeoutMs: 5000 })
      return ran.exitCode === 0 ? { isThere: true } : { isThere: false, why: 'failed', detail: firstLine(ran.stderr) || `exit ${ran.exitCode}` }
    }
    if (way === 'tmux') {
      const listed = await $.process.run(['tmux', 'list-panes', '-a', '-F', PANES], { timeoutMs: 5000 })
      const pane = listed.exitCode === 0 ? paneOn(listed.stdout, tty ?? '') : undefined
      if (!pane) return { isThere: false, why: 'not-found' }
      const shown = await $.process.run(['tmux', 'select-window', '-t', pane], { timeoutMs: 5000 })
      if (shown.exitCode !== 0) return { isThere: false, why: 'failed', detail: firstLine(shown.stderr) }
      await $.process.run(['tmux', 'select-pane', '-t', pane], { timeoutMs: 5000 })
      // Its window may be in another tmux session: one this client can be switched to, or not.
      await $.process.run(['tmux', 'switch-client', '-t', pane], { timeoutMs: 5000 }).catch(() => undefined)
      return { isThere: true }
    }
    const ran = await $.process.run(['osascript', '-e', ITERM, tty ?? ''], { timeoutMs: 5000 })
    if (ran.exitCode !== 0) return { isThere: false, why: 'failed', detail: firstLine(ran.stderr) }
    return ran.stdout.trim() === 'found' ? { isThere: true } : { isThere: false, why: 'not-found' }
  } catch (err) {
    return { isThere: false, why: 'failed', detail: firstLine(err instanceof Error ? err.message : String(err)) }
  }
}
