# Security

中文说明见[下方](#安全问题)。

## Report a problem

Please report security problems privately, not in a public issue:
[open a private report](https://github.com/junwen-lu/usage-gauge/security/advisories/new)
(the repository's **Security** tab, then **Report a vulnerability**).

Say which version you use, what happens and how to reproduce it. Never include a login token or the
contents of `.credentials.json`, not even in a private report.

Fixes go into the latest version only, so please check that it still happens there.

## What the plugin can reach

- **Your Claude Code login token.** It is read from the macOS keychain item `Claude Code-credentials` (with
  the system's `security` command) or from Claude Code's `.credentials.json`, and only to ask for the
  per-model limits. It is not stored, logged or shown. Set `modelLimits` to `false` and it is never read.
- **One host.** The token goes to `api.anthropic.com` and nowhere else; it is also the only host in
  the plugin's manifest. There are no analytics.
- **What it keeps.** Your choice of language and view, in Claude Code's own storage for the plugin.

The code for this is `readToken` and `fetchAccount` in [hooks/register.tsx](hooks/register.tsx) and
[hooks/account.ts](hooks/account.ts). Anything that breaks one of these points is a security problem.

---

## 安全问题

请私下报告，不要发公开 issue：[提交私密报告](https://github.com/junwen-lu/usage-gauge/security/advisories/new)
（仓库的 **Security** 标签页，再点 **Report a vulnerability**）。

请写明所用版本、现象和复现步骤。不要附上登录令牌或 `.credentials.json` 的内容，私密报告里也不要。
只在最新版本里修复，报告前请先确认最新版仍有这个问题。

插件能接触到的东西：

- **Claude Code 的登录令牌**：从 macOS 钥匙串的 `Claude Code-credentials`（通过系统的 `security` 命令）或 Claude Code 的
  `.credentials.json` 读取，只用来查询按模型计的额度，不保存、不写日志、不显示。把 `modelLimits` 设为 `false` 就完全不读取。
- **只访问一个地址**：令牌只发给 `api.anthropic.com`，插件清单里也只声明了这一个地址，没有任何统计。
- **保存的内容**：只有你选的语言和视图，存在 Claude Code 给插件的存储里。

违反以上任何一条，都算安全问题。
