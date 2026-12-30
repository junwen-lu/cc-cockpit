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
| `hooks/register.tsx` | the hooks: what is read from Claude Code, kept, and drawn |
| `hooks/format.ts` | figures to text: gauges, colours, fitting a width, forecasts, `/gauge` |
| `hooks/i18n.ts` | every word shown, by language |
| `hooks/why.ts` | why a turn cost what it did |
| `hooks/history.ts` | the days kept, and the `/gauge-history` report |
| `hooks/account.ts` | the usage endpoint's answer, and whose limits it is |
| `types/index.d.ts` | the state the mod keeps |
| `.claude-plugin/plugin.json` | the manifest and the settings |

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
