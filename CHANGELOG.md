# Changelog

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
