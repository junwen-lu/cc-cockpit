# Changelog

## 0.18.0 — 2026-12-31

- Switch to another session from this one: `/gauge-sessions 1`, or a part of its name, brings its terminal
  forward, and in the fullscreen view so does a click on its part of the other sessions' line. In iTerm2 its
  tab is selected, in tmux its pane; for any other terminal, set `jumpCommand` to a command that switches.
  Where there is no way the line stays plain text. Nothing is typed into the other session, and nothing of it
  is read.
- The copy button on a turn's end line is easier to see and to hit: it reads `⧉ copy`, not `⧉` alone, and sits
  after a ` · ` like the other parts. Once copied it reads a green `✓ copied` for two seconds, then is the
  button again; the toast that said the same is gone.
- Keep the gauges out of the desktop app with `showOnDesktop` off; the terminal still draws them. It is on by default.
- A background session left behind no longer shows as waiting for you for ever: one with no process, not at work
  and started over a week ago is only in `/gauge-sessions`, where `claude rm <id>` is given to take it off.

## 0.17.1 — 2026-12-31

- A session's age is rounded down. It was rounded up: a session open for 61 seconds read `2m`, and one open
  for 3h01m read `4h`. The same for the ages `/gauge-sessions` lists.
- On a subscription, a session that has a cost before Claude Code reports its limits, such as a resumed one,
  no longer shows that cost until the first reply, nor does `/gauge` call it billed per token, once the
  account's limits are known.

## 0.17.0 — 2026-12-30

- While you have other Claude Code sessions on this machine, a last line shows what they are doing: how many
  wait for you, and which, how many work and how many are idle. A warning tells you when one starts waiting.
  Turn both off with `showOtherSessions`.
- `/gauge-sessions` lists them: what each does or waits for, its name, folder and age.

## 0.16.0 — 2026-12-30

- A new first line shows the repository you are in: its name, the branch, conflicts, uncommitted changes and
  commits not pushed yet. Turn it off with `showRepo`.

## 0.15.0 — 2026-12-30

- **The plugin is now called `cc-cockpit`**, as it shows more than usage. The commands keep their names.
  An installed `usage-gauge` turns into it: run `claude plugin marketplace update usage-gauge`, then start a
  new session (if nothing shows, `/reload-plugins`). The chosen language and view and the days
  `/gauge-history` has recorded start over; check any setting you changed.
- A session starts without waiting for the request for your limits, which could take long on a slow network.
- Per-model limits such as Fable come back sooner when the endpoint refuses (429): it is asked again after
  30 seconds, not 5 minutes, and waits twice as long each time it refuses again, up to 5 minutes.
- `/gauge` typed right after the start waits for the limits.
- A long session takes less memory: the ends of all its replies were kept, now only the latest request's are.
- The code is in smaller files, by what each does; `CONTRIBUTING.md` lists them.

## 0.14.1 — 2026-12-30

- A new session shows the context line at once: `~40k / 400k used`, an estimate until the first response,
  and the model.
- After `/clear` or a resume the gauge comes back at once, in the language and view you chose. It was gone
  until the next turn, then in English with everything shown.
- With several sessions open, per-model limits such as Fable no longer go missing: each session asked for them
  and the endpoint refused (429). They now share one answer, and keep the last one when a request fails.
- The session's first minute reads `just started`, not a number of seconds that stood still.
- `/model` shows a model Claude Code has no label for (such as Opus 5.6) at once, too.

## 0.14.0 — 2026-12-30

- `/gauge-history` shows what the last 7 days cost, by day, project and model, each with its
  tokens and cache hit rate, over all your sessions;
  `/gauge-history 30` shows more days, `/gauge-history clear` erases them. It is recorded from this version on,
  on your machine only, for 90 days. Turn it off with `history`.
- In Chinese the effort reads `Opus 5.6 (高)`: 低, 中, 高, 超高 and 最高 for Low to Max.
- `SECURITY.md` says how to report a security problem privately, and what the plugin can reach.

## 0.13.2 — 2026-12-30

- With `NO_COLOR` set the bars are `██████▒░`: in 0.13.1 all their cells looked alike.
- In the `light-ansi` theme, room to spare no longer has the green of what is used.

## 0.13.1 — 2026-12-30

- Bars are as tall as the text. In 0.13.0 they filled the whole row in some terminals, iTerm2
  among them, and touched the bar above.
- No line on the limit bars any more: dark green is what an even use would have reached by now, so
  room to spare, and red is what is used past it.

## 0.13.0 — 2026-12-30

- The end line says why a turn cost much, such as `cost: $1.62 (cache expired, 180k cached again)` or
  `(subagents 56%)`; from the red threshold also a long context, new input or output. Turn it off
  with `costReason`.
- Bars are `[█████░░░]` now, eight cells wide; `barStyle: shade` with `barWidth: 5` brings the old ones back.
- The `│` on each limit's bar is where an even use until the reset would be by now: filled short of
  it is room to spare; past it the line turns red and the cells beyond it yellow. `/gauge` gives the figure. Turn it off with `paceMark`.
- The line under background subagents' last result has its figures again (missing in 0.12.12), and they
  cover all the time the line gives, the subagents' work included.

## 0.12.12 — 2026-12-30

- A turn's cost and tokens count from when the turn starts. A message sent while Claude was still
  answering restarted the count, so the end line showed too little.
- An end line shows its own turn's figures and copies its own answer, even when another turn took
  as long, and keeps them for the latest 200 turns instead of 30. When the turn is not certain it
  shows nothing.
- New settings for the colours: `speedWarn`, `speedCritical`, `costWarn`, `costCritical`.
- The login token is not read and the usage endpoint not asked when the session is billed
  elsewhere: Bedrock, Vertex, Foundry, an API key, a key helper or a gateway.
- With `CLAUDE_CONFIG_DIR` set, the default account's login is no longer read from the macOS keychain.
- Bedrock's and Vertex's model names read as the others (`Opus 5.6`); new model families get a name.
- The locale comes from `LC_ALL`, `LC_MESSAGES`, then `LANG`; weekdays in `/gauge` follow the language.
- Every word shown is in one table, so a language can be added in one place (see `CONTRIBUTING.md`).
- The tests run on GitHub at every push.

## 0.12.11 — 2026-12-30

- The end line shows the tokens a turn used, such as `↑in 9.1k ↓out 5.3k`: new input and output,
  subagents' included. Input read from the cache is left out: it is cheap, and the whole
  conversation counts again at every request.

## 0.12.10 — 2026-12-30

- A turn with a single reply shows its speed on the end line only, not twice.
- The end line says `avg` before the speed of a turn of several requests: all its output tokens
  over all its requests' time, those that only call tools included.

## 0.12.9 — 2026-12-30

- Each reply in a turn has its output speed on the line under it, that of the request that wrote
  it. Turn it off with `replySpeed`.
- Speeds of under 100 tokens show in grey, on the end line too, instead of being left out.

## 0.12.8 — 2026-12-30

- The output speed moves from the last line to each turn's end line, beside the cost
  (`cost: $0.42 · 98 tok/s`), so every turn keeps its own. Left out under 100 tokens.
- It is coloured: green from 50 tok/s, yellow from 20, red below.

## 0.12.7 — 2026-12-30

- The last line ends with the output speed, such as `104 tok/s`: the latest turn's output tokens
  over its requests' time, the wait for the first token included, tools and subagents not. It
  updates after each request; under 100 tokens the previous figure stays.

## 0.12.6 — 2026-12-30

- After switching to a model with no saved effort, show none until the next request says it.
  0.12.5 showed the top-level `effortLevel`, which is not what such a model runs at.
- A model Claude Code gives no label for reads like the others, in colour: `Opus 5.6`, not
  `claude-opus-5-6`.

## 0.12.5 — 2026-12-30

- The model and effort follow `/model`, `/config` and `/effort` at once instead of at the next
  request, and show from the start of a session. A `CLAUDE_CODE_EFFORT_LEVEL` pin is respected.
- Known limits: an effort picked for this session only shows from the next request, and
  UltraCode toggled in the `/effort` picker is not visible to mods.

## 0.12.4 — 2026-12-30

- The model on the context line is coloured by family (Opus, Fable, Sonnet, Haiku) and followed
  by the effort the main thread's requests carry: `Opus 5.5 (High)`, or `(UltraCode)` when the
  session's `ultracode` setting is on. XHigh, Max and UltraCode are yellow.

## 0.12.3 — 2026-12-30

- The last line shows how long the prompt cache stays warm after its hit rate:
  `缓存命中 96%（剩 47分钟）` / `cache hits 96% (47m left)`, yellow in its last five minutes,
  when a message keeps it warm.

## 0.12.2 — 2026-12-30

First tagged release.

### Under the prompt, three lines

- **Context**: how full the window is (against `autoCompactWindow` when it is smaller, as
  `/context` measures), tokens used, distance to auto-compaction, compactions so far, what the
  last turn added, and the model.
- **Limits**: the 5-hour and weekly windows, and per-model weekly limits such as Fable when the
  subscription has them. Run-out forecasts from the recent pace; reset times only when a limit
  needs attention.
- **The rest**: session age, turns, background tasks, prompt-cache hit rate, cost when billed per
  token, and how long the last turn took.
- Each line fits the terminal's width and never wraps: in a narrow window the least important
  parts go first.

### Turn end line

- Under each turn's end line, what the turn cost, coloured by amount, and a ⧉ button that
  copies the turn's answer (fullscreen terminal; `⧉ /copy` on the main screen).

### Reminders

- A system notification when a limit at its critical level resets.
- Toasts when a limit or the context passes its thresholds, and before an idle session's
  prompt cache expires.

### Commands

- `/gauge`: the details.
- `/gauge-view [full|limits|off]`: switch views.
- `/gauge-lang [zh|en|auto]`: switch between Chinese and English.

Chinese and English throughout; every option settable in `/config`.
