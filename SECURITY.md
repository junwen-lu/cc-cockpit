# Security

中文说明见[下方](#安全问题)。

## Report a problem

Please report security problems privately, not in a public issue:
[open a private report](https://github.com/junwen-lu/cc-cockpit/security/advisories/new)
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
- **What it keeps.** In Claude Code's own storage for the plugin, on your machine: your choice of language
  and view, and for `/gauge-history` each day's cost and tokens by project folder (its path) and model, for
  90 days; and the last reading of your limits (percentages and reset times). No prompts or answers. `/gauge-history clear` erases the history; set `history` to `false` and none is kept.
- **Your repository.** Its name, branch and how much is uncommitted or unpushed, asked of Claude Code and
  only shown: not stored, not sent.
- **Your other sessions.** Their names, folders and what they are doing, asked of Claude Code with its own
  `claude agents --json`, never their content, and only shown: not stored, not sent. Set `showOtherSessions` to
  `false` and it is asked only when you type `/gauge-sessions`.
- **Your terminal, when you switch to another session.** Only when you click a session on the other sessions'
  line or type `/gauge-sessions` with its number or name: the plugin asks `ps` for the terminal device of that
  session's process, then tells iTerm2 (with the system's `osascript`) or tmux to select the tab or pane on it,
  or runs the command you set as `jumpCommand`. No shell reads that command, and only the device, the process
  number and the session id are filled into it. Nothing is typed into the other session, and nothing of it is read.

The code for this is `readToken` and `fetchAccount` in [hooks/endpoint.ts](hooks/endpoint.ts) and
[hooks/account.ts](hooks/account.ts), and `goTo` in [hooks/jump.ts](hooks/jump.ts). Anything that breaks one of
these points is a security problem.

---

## 安全问题

请私下报告，不要发公开 issue：[提交私密报告](https://github.com/junwen-lu/cc-cockpit/security/advisories/new)
（仓库的 **Security** 标签页，再点 **Report a vulnerability**）。

请写明所用版本、现象和复现步骤。不要附上登录令牌或 `.credentials.json` 的内容，私密报告里也不要。
只在最新版本里修复，报告前请先确认最新版仍有这个问题。

插件能接触到的东西：

- **Claude Code 的登录令牌**：从 macOS 钥匙串的 `Claude Code-credentials`（通过系统的 `security` 命令）或 Claude Code 的
  `.credentials.json` 读取，只用来查询按模型计的额度，不保存、不写日志、不显示。把 `modelLimits` 设为 `false` 就完全不读取。
- **只访问一个地址**：令牌只发给 `api.anthropic.com`，插件清单里也只声明了这一个地址，没有任何统计。
- **保存的内容**：都在本机，存在 Claude Code 给插件的存储里。包括你选的语言和视图，以及供 `/gauge-history` 使用的每日花费和
  token 用量，按项目文件夹（含路径）和模型记录，保留 90 天；还有最近一次读到的额度（百分比和重置时间）。不保存提问和回答。`/gauge-history clear` 清空记录，把 `history` 设为 `false` 就不记录。
- **代码仓库**：通过 Claude Code 读取仓库名、分支，以及未提交和未推送的数量，只用来显示，不保存也不发送。
- **其他会话**：通过 Claude Code 自带的 `claude agents --json` 读取它们的名字、文件夹和状态，不读取对话内容，只用来显示，不保存也不发送。
  把 `showOtherSessions` 设为 `false` 后，只有输入 `/gauge-sessions` 时才读取。
- **切到另一个会话时会操作你的终端**：只在你点了"其他会话"那一行，或输入 `/gauge-sessions` 加编号或名字时才发生。插件用 `ps`
  查出那个会话的进程所在的终端设备，然后让 iTerm2（通过系统的 `osascript`）或 tmux 选中对应的标签页或窗格，或者运行你在
  `jumpCommand` 里设的命令。这条命令不经过 shell，填进去的只有终端设备、进程号和会话编号。不会往那个会话里输入任何东西，也不读取它的内容。

违反以上任何一条，都算安全问题。
