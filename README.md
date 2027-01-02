# cc-cockpit

English | [简体中文](README.zh-CN.md)

[![test](https://github.com/junwen-lu/cc-cockpit/actions/workflows/test.yml/badge.svg)](https://github.com/junwen-lu/cc-cockpit/actions/workflows/test.yml)

A Claude Code mod that keeps Claude's usage in view under the prompt's hint line, a line each:
the repository you are in, the context window, your limits, the session, and your other sessions.

![cc-cockpit under the Claude Code prompt](docs/screenshot-en.png)

```
Repo my-app · feat/login · 3 files changed +120 -4 · 2 unpushed
Context ██████░░ 72% · 286k / 400k used · 81k to auto-compact · compacted 1× · Opus 5.6 (High)
5-hour ▒▒▒░░░░░ 5%   Weekly ██████▒░ 72%   Fable weekly ███████░ 89.5% runs out in ~17h · resets in 1d
Session 33m · 2 turns · cache hits 99% · last turn 2m24s
Other sessions 1 waiting for you: Fix login (a permission) · 2 working · 1 idle
```

In Chinese (by default it follows Claude Code's own language; switch any time with `/gauge-lang`):

```
仓库 my-app · feat/login · 已改 3 个文件 +120 -4 · 未推送 2 个提交
上下文 ██████░░ 72% · 已用 286k / 400k · 距自动压缩 81k · 已压缩1次 · Opus 5.6 (高)
5小时额度 ▒▒▒░░░░░ 5%   本周额度 ██████▒░ 72%   Fable本周 ███████░ 89.5% 约17小时后用完 · 1天后重置
会话 33分钟 · 2轮对话 · 缓存命中 99% · 上一轮 2分24秒
其他会话 1 个在等你: 修复登录（确认权限） · 2 个在干活 · 1 个空闲
```

- **Repository line**, when the folder is in one: its name (the remote's, else the folder's), the branch
  (`detached` and the commit when on none), `worktree` in a linked one, conflicts, files changed since the last
  commit with their lines, and commits no remote has yet. What is zero is left out. It is read through
  Claude Code after each turn and every `refreshSeconds`, so a branch switched elsewhere shows within
  half a minute. Turn it off with `showRepo`.
- **Context line**: how full the window is (measured as `/context` does: against your
  `autoCompactWindow` when it is smaller than the model's window), tokens used, how far until auto-compaction, what the
  last turn added, how many times this session has compacted (yellow from 3: early details may
  be lost), and the model in its family's colour with the effort it runs at, such as
  `Opus 5.6 (High)`, yellow at XHigh and Max. Both follow `/model` and `/effort` at once; an
  effort picked for this session only, or a model's own default, shows from the next request. `(UltraCode)` shows when the
  `ultracode` setting is on (`--settings`); mods cannot see it when toggled in the `/effort` picker.
- **Limits line**: your subscription's 5-hour and weekly windows, and per-model weekly limits such
  as **Fable** when your subscription has them. A limit shows when it resets only once it needs
  attention (yellow at 80%, red at 95%), or when at its pace it will **run out before it resets**:
  the pace of the last two hours when there is one, else the window's average so far.
  A limit's bar also sets the use against an even one until the reset: the muted green (`▒` above; dark
  on a dark theme, pale on a light one) is what an even use would have reached by now, so room to spare,
  and red is what is used past it. Turn it off with `paceMark`.
- **Session line** (dim): session age, turns, running background tasks, prompt-cache hit rate and how long
  the cache stays warm (yellow in its last five minutes; "cache expired" once it has), the estimated cost when billed per token, and how long the last turn took.
- **Other sessions line**, while you have any on this machine: how many wait for you (yellow, with the latest two by
  name, and for a single one what it waits for: a permission, a question), how many are working, and how
  many are idle, done and ready for your next prompt. Sessions in other terminals count, and background ones
  (`claude --bg`), which can wait for you with no window open. One left behind, with no process and started over a week ago,
  is only in `/gauge-sessions`. It is read after each turn and every `refreshSeconds`. Turn it off with `showOtherSessions`. In the fullscreen view a click on a part of the line
  [switches to a session](#switching-to-another-session) it counts.

Everything is grey except the bars, the model and the changed lines, and any other figure only turns colour when it needs attention.
`/gauge` has the rest: context by category, auto-compaction distance, the model, tool calls,
per-turn tokens, reset times, the cache's last miss cause and the cost.

Gauges are green, turn yellow at the warning threshold and red at the critical one.

## Narrow windows

Each line fits the terminal's width and never wraps. In a narrow window the least important parts
go first: on the context line the model, the last turn, then the compaction details; on the
limits line the names shorten (`5h`, `Week`, `Fable`), then reset times give way to run-out
forecasts, then the bars shorten and go; on the session line the last turn and the turn count; on the
repository line the changes, then the commits to push, and the branch last; on the other sessions' line the
idle, the working, then the names of those that wait.

## Turn end line

Under each turn's end line, what the turn cost, its output speed, the tokens it used and a copy button:

```
✻ Baked for 1m 8s
  cost: $0.42 · avg 98 tok/s · ↑in 9.1k ↓out 5.3k · ⧉ copy
```

- **Speed**: the turn's output tokens over its requests' time, the wait for the first token
  included, tools and subagents not (`avg` when it made several requests, those that only call
  tools count too); green from 50, yellow from 20, red below (`speedWarn`, `speedCritical`: set them to what is
  slow for your model and provider). Grey when
  the turn wrote under 100 tokens: the wait is then most of the time, and the figure says little.
- **Tokens**: ↑ is new input (what the cache did not hold), ↓ is output, subagents' included. Input
  read from the cache is left out: it is cheap, and the whole conversation counts again at every
  request. A large ↑ on a small question usually means the cache had expired.
- **Each reply** in a turn has its own speed on the line under it, that of the request that wrote
  it. Requests that only call tools have no text to put it under, and a turn with a
  single reply shows its speed on the end line only. Turn it off with `replySpeed`.
- **Copy**: in the fullscreen terminal, click **⧉ copy** to put that turn's answer on the
  clipboard; it reads a green `✓ copied` for two seconds, then is the button again. On the main
  screen clicks do not reach it, so the line reads `⧉ /copy`: Claude Code's own `/copy` copies
  the latest answer.
- **Cost**: the session cost's growth over the turn, an estimate on a subscription. Green
  under $0.50, yellow under $2, red from there (`costWarn`, `costCritical`). Hidden when `showCost` is `never`.
- **Why it cost that**: after a cost that is not green, what most of it went to:
  - `subagents 56%`: subagents' work.
  - `cache expired, 180k cached again`: the conversation had left the prompt cache and was sent anew;
    also `model changed`, `effort changed` or `cache lost`.
  - From red only: `40 requests × 300k context` (a long conversation read back at every request; a
    `/compact` or a new session helps), `250k new input`, or `mostly output`.

  Nothing when no part reaches 40%, or when the window is too narrow. The shares are estimates
  from token counts and list-price ratios. Turn it off with `costReason`.
- **Background subagents**: the line under their last result covers all the time it gives, from the turn
  that launched them, so their cost is in it.
- Only turns that end while the mod is loaded get the line, and it stays for the latest 200. Turn it off with `turnFooter`.

## Reminders

When a limit that reached its critical level resets, a system notification tells you, so you
need not watch the terminal while you wait.

Warnings (toasts) appear once each when a rate-limit window passes the warning and critical
thresholds, when the context window passes its threshold (with a hint to `/compact`), and
shortly before an idle session's prompt cache expires. One more appears each time another session starts
waiting for you, within half a minute; not for those already waiting when this one opened.

## Commands

Type **`/gauge-view`** to switch views: with no argument it cycles **full** → **limits**
(the limits line alone) → **off**; or name one, `/gauge-view limits`. The choice is kept across
sessions. It works while Claude is still answering.

Type **`/gauge-lang`** to switch the language: with no argument it takes the next one;
`/gauge-lang zh`, `/gauge-lang en`, or `/gauge-lang auto` to follow Claude Code's language
again. The choice is kept across sessions and outranks the `language` setting.

Type **`/gauge`** for the details: context tokens by category, each window's reset time,
the prompt cache's TTL, last miss cause and session hit rate, and the cost estimate.

Type **`/gauge-history`** for what the last 7 days cost, by day, project and model:

```
By day
12-28  Mon    ■■■■         $8.20  ↑in 410k ↓out 62k   cache hits 93%
12-29  Tue    ■■■■■■■■■■  $21.35  ↑in 1.1M ↓out 148k  cache hits 95%
12-30  Today  ■■■■■■      $12.40  ↑in 620k ↓out 88k   cache hits 91%

By project
web  $30.10  72%  ↑in 1.5M ↓out 210k  cache hits 95%
api  $11.85  28%  ↑in 630k ↓out 88k   cache hits 90%

By model
Opus 5.6   $41.10  98%  ↑in 1.7M ↓out 270k  cache hits 94%
Haiku 5.5   $0.85   2%  ↑in 430k ↓out 28k   cache hits 81%
```

- `/gauge-history 30` shows more days (up to 90, which is how long they are kept);
  `/gauge-history clear` erases them.
- All your sessions on this machine count, `claude -p` and subagents included, from when the mod was
  installed: earlier use is not known to it. A git worktree counts as its repository.
- `cache hits` is the share of input read from the prompt cache, which costs far less; above the lists, the total
  with the tokens read, written and uncached. A model or project with a low share is a place to save.
- The cost is Claude Code's own estimate, as in `/cost`, and not your bill: usage inside a subscription is not billed.
  It includes the small requests Claude Code makes for itself in the background; the tokens and cache hits are the
  conversation's and its subagents' alone, so `/cost` shows somewhat more tokens.
- It is kept on your machine only. Turn it off with `history`.

Type **`/gauge-sessions`** for your other sessions, those that wait for you first:

```
waiting for you (a permission)  Fix login    web   open for 25m
waiting for you                 Update docs  site  open for 1d3h  background 7c5dcf5d
working                         Add search   api   open for 2h10m
```

`claude attach 7c5dcf5d`, in another terminal, opens a background session; `claude rm 7c5dcf5d` takes it off
the list and keeps its conversation.

### Switching to another session

`/gauge-sessions 1`, or `/gauge-sessions login`, brings that session's terminal forward: the list numbers the
sessions when this one can. In Claude Code's fullscreen view a click on the line under the prompt does the
same, for the first session of the part you click: one that waits, works or is idle.

No program can tell every terminal to show another tab, so this works where the terminal has a way:

- **iTerm2**: the session's tab is selected, in its window. macOS may ask once whether to allow it.
- **tmux**: the session's pane is selected, in its window, when this session runs in the same tmux.
- **Any other**: set `jumpCommand` to a command that switches, with `{tty}` for the session's terminal device
  (`/dev/ttys003`), `{pid}` for its process and `{id}` for its session id. No shell reads it; to have one,
  name it: `sh -c 'my-switch "$1"' _ {tty}`. If you write one for your terminal, please
  [open an issue](https://github.com/junwen-lu/cc-cockpit/issues) so that it can be built in.

Where there is no way the line is plain text, and `/gauge-sessions 1` says so. A background session has no
terminal: `claude attach` opens it. Nothing is typed into the other session, and nothing of it is read.

## Where the figures come from

Context, the 5-hour and 7-day windows, the cache and the cost come from Claude Code itself
(`$.session.usage()` and the `session.measure` event).

Per-model weekly limits such as Fable are not exposed to mods, so the gauge reads them from
the same endpoint Claude Code's `/usage` uses (`api.anthropic.com/api/oauth/usage`). To do
that it reads your Claude Code login token on your machine (the macOS keychain item
`Claude Code-credentials`, or `~/.claude/.credentials.json`) and sends it only to
`api.anthropic.com`: at most once a minute while you work and every 5 minutes otherwise, by all open
sessions together, which share the answer. Refused (429), it asks again after 30 seconds, then waits twice
as long each time, up to 5 minutes. The endpoint is undocumented and may change; if it fails or refuses, the
last answer stays for up to an hour, then the per-model gauges are hidden. Turn it off with
the `modelLimits` setting.

It is not asked when the session is billed elsewhere: Bedrock, Vertex or Foundry, an API key, a
key helper or a gateway. The gauge then shows what Claude Code reports: context, cache, cost,
speed and tokens. With `CLAUDE_CONFIG_DIR` set, only that folder's `.credentials.json` is read, as
the default keychain item may be another account's; without that file the per-model gauges stay hidden.

The other sessions come from Claude Code's own `claude agents --json`, so `claude` has to be on the PATH;
without it there is no line for them. Sessions under another `CLAUDE_CONFIG_DIR` are not in it.

Nothing else leaves your machine: no analytics, no other host. To report a security problem
privately, see [SECURITY.md](SECURITY.md).

## Compatibility

Made for Claude Code's mods, and tested with 2.1.346. The gauges draw in the terminal and the desktop app
(turn them off in the app alone with `showOnDesktop`; `/gauge-view off` hides them everywhere); the turn end line in the terminal only. The colours are the theme's own, the
colour-blind and 16-colour themes included; with `NO_COLOR` the bars tell their cells apart by shape. The tests run on Linux, macOS and Windows.

## Settings

Set these in `/config` (or when installing):

| Setting | Default | |
| --- | --- | --- |
| `limitWarn` | 80 | rate-limit warning, % |
| `limitCritical` | 95 | rate-limit critical, % |
| `contextWarn` | 85 | context warning, % |
| `modelLimits` | true | show per-model weekly limits (reads your local login token, see above) |
| `cacheWarnSeconds` | 60 | warn this long before the cache expires; 0 = off |
| `toasts` | true | show warnings |
| `resetNotify` | true | system notification when a limit at its critical level resets |
| `showCost` | auto | `auto` (only per-token billing), `always`, `never` |
| `barWidth` | 8 | cells per gauge; 0 = percentages only |
| `barStyle` | block | `block` █, `shade` ▰▱, `line` ━, `dots` ●○ |
| `paceMark` | true | set each limit's bar against an even use: muted green = to spare, red = past it |
| `language` | auto | `auto` (Claude Code's language, then the locale), `zh`, `en` |
| `refreshSeconds` | 30 | countdown refresh between turns |
| `speedWarn` | 50 | an output speed under this is yellow, tok/s |
| `speedCritical` | 20 | an output speed under this is red, tok/s |
| `costWarn` | 0.5 | a turn's cost from this is yellow, $ |
| `costCritical` | 2 | a turn's cost from this is red, $ |
| `costReason` | true | say why a turn cost much |
| `history` | true | keep each day's cost and tokens for `/gauge-history`, on this machine only |
| `showRepo` | true | the repository, its branch, uncommitted changes and unpushed commits |
| `showOtherSessions` | true | what your other sessions are doing, and a warning when one starts waiting for you |
| `jumpCommand` | | the command that [switches to another session](#switching-to-another-session); empty in iTerm2 and tmux, which need none |
| `showOnDesktop` | true | the lines under the prompt in the desktop app too; `false` = in the terminal only |
| `showSession` | true | the session line |
| `showLastTurn` | true | what the last turn added and took |
| `turnFooter` | true | cost, output speed, tokens and a `⧉ copy` button on each turn's end line |
| `replySpeed` | true | the output speed under each reply |

## Install

At the prompt of a Claude Code terminal session:

```
/plugin install cc-cockpit --marketplace junwen-lu/cc-cockpit
```

Answer `y` to add the marketplace, then pick a scope (user is first). From a shell:

```
claude plugin install cc-cockpit --marketplace junwen-lu/cc-cockpit
```

Coming from `usage-gauge`, this plugin's name before 0.15.0? Update its marketplace, and the next session
you start has `cc-cockpit` in its place (if nothing shows, run `/reload-plugins`). The recorded history
starts over.

```
claude plugin marketplace update usage-gauge
```

In the desktop app: click + next to the prompt box, then Plugins, Add marketplace with
`junwen-lu/cc-cockpit`, then Add plugin.

## Develop

```
claude --plugin-dir ./
claude plugin validate .
claude plugin test .
```

[CONTRIBUTING.md](CONTRIBUTING.md) says where things are and how to add a language.

## Changes

See [CHANGELOG.md](CHANGELOG.md).

## License

MIT
