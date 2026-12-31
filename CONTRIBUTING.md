# Contributing

Bug reports, translations and pull requests are welcome.

## Run it

```
claude --plugin-dir ./        # a session with your copy loaded; saving a file reloads it
claude plugin validate .
claude plugin test .
npx -p typescript@5 tsc -p .  # once such a session has written .claude-plugin/types
```

The tests need no login and send no request. CI validates and tests on Linux, macOS and Windows;
the type check runs only on your machine, so run it before a pull request.

## Where things are

| | |
| --- | --- |
| `hooks/register.tsx` | the hooks, and what each one sets off |
| `hooks/drawing.tsx` | what is drawn: the gauges, the line under a turn, the speed under a reply |
| `hooks/commands.ts` | the `/gauge` commands |
| `hooks/gauge.ts` | a reading of the session, its warnings and reminders |
| `hooks/endpoint.ts` | the login token, and the request for the account's limits |
| `hooks/model.ts` | the model and effort in use |
| `hooks/turns.ts` | what each turn cost and used |
| `hooks/speed.ts` | which reply a request's speed belongs to |
| `hooks/repo.ts` | the repository the session is in |
| `hooks/peers.ts` | the other sessions, and the `/gauge-sessions` report |
| `hooks/jump.ts` | switching to another session's terminal: iTerm2, tmux, or the user's own command |
| `hooks/ledger.ts` | recording the history |
| `hooks/state.ts` | the state shared by the files above, and the settings in use |

These work without Claude Code, on values alone, and most tests are for them:

| | |
| --- | --- |
| `hooks/config.ts` | the settings, checked and filled in |
| `hooks/figures.ts` | the figures: a reading, limits, what to warn of |
| `hooks/forecast.ts` | when a limit runs out at its pace |
| `hooks/layout.ts` | the lines under the prompt: what goes in each, bars, fitting a width |
| `hooks/text.ts` | figures as text, and their colours |
| `hooks/details.ts` | the `/gauge` report |
| `hooks/history.ts` | the days kept, and the `/gauge-history` report |
| `hooks/why.ts` | why a turn cost what it did |
| `hooks/account.ts` | the usage endpoint's answer, and whose limits it is |
| `hooks/i18n.ts` | every word shown, by language |

And around them:

| | |
| --- | --- |
| `types/index.d.ts` | the state the mod keeps |
| `.claude-plugin/plugin.json` | the manifest and the settings |

Claude Code reads the code to list what a mod can do, and refuses to load what it cannot follow. Across
files, pass `$` only to a `function` declaration, not an arrow function, and use an `atom` only in the
file that defines it.

## Add a language

1. In `hooks/i18n.ts`, add an entry to `STRINGS`, typed `Strings`: the type check lists what is missing.
2. Add its code to `lang` in `types/index.d.ts`, and to the options of `language` in `.claude-plugin/plugin.json`.

## What a change should keep to

- **Right or absent.** Leave a figure out rather than show one that may be another turn's or account's.
- **Quiet.** Grey by default; colour for what needs attention.
- **No assumptions about the reader's setup.** What is slow, expensive or nearly full differs by plan,
  model and provider: make a threshold a setting.
- **Nothing leaves the machine** but the request to `api.anthropic.com` that the README describes.
- A bug fix comes with a test that fails without it. Add a line to `CHANGELOG.md`.
