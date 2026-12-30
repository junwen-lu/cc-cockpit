# cc-cockpit

[English](README.md) | 简体中文

[![test](https://github.com/junwen-lu/cc-cockpit/actions/workflows/test.yml/badge.svg)](https://github.com/junwen-lu/cc-cockpit/actions/workflows/test.yml)

一个 Claude Code mod：在输入框下方的提示行下面，分行显示当前所在的代码仓库、上下文、额度和会话信息。

![cc-cockpit 显示在 Claude Code 输入框下方](docs/screenshot.png)

```
仓库 my-app · feat/login · 已改 3 个文件 +120 -4 · 未推送 2 个提交
上下文 ██████░░ 72% · 已用 286k / 400k · 距自动压缩 81k · 已压缩1次 · Opus 5.6 (高)
5小时额度 ▒▒▒░░░░░ 5%   本周额度 ██████▒░ 72%   Fable本周 ███████░ 89.5% 约17小时后用完 · 1天后重置
会话 33分钟 · 2轮对话 · 缓存命中 99% · 上一轮 2分24秒
```

显示语言默认跟随 Claude Code 的语言设置，随时可以用 `/gauge-lang` 切换。

- **仓库行**（当前文件夹在代码仓库里才显示）：
  - 仓库名：优先用远程仓库的名字，没有就用文件夹名。
  - 当前分支；不在任何分支上时显示"不在分支上"和提交号。用的是另建的 git 工作树时会标出"工作树"。
  - 冲突数、上次提交之后改动的文件数和增删行数，以及还没推送的提交数。为 0 的不显示。
  - 每轮结束后以及每隔 `refreshSeconds` 更新一次，所以在别处切换分支，半分钟内会跟着变。不想要可以把 `showRepo` 设为 `false`。
- **上下文行**：
  - 上下文窗口用了多少。算法和 `/context` 一致：如果设置了 `autoCompactWindow`，且它比模型窗口小，就按它算。
  - 已用 token 数。
  - 距离自动压缩还差多少。
  - 上一轮对话增加了多少。
  - 本会话已压缩几次。达到 3 次会变黄，提醒你早期内容可能已丢失。
  - 当前模型（按系列上色）和 effort，例如 `Opus 5.6 (高)`；五档显示为低、中、高、超高、最高，后两档为黄色。用 `/model`、`/effort` 切换后立刻更新；只用于本会话的 effort，或没保存过 effort 的模型，要等下一次请求才显示。用 `--settings` 打开 `ultracode` 时显示 `(UltraCode)`；在 `/effort` 选择器里打开的，插件读不到。
- **额度行**：
  - 订阅的 5 小时额度和本周额度。
  - 按模型计的每周额度，例如 **Fable**（订阅里有才显示）。
  - 重置时间只在需要注意时显示：用到 80% 变黄、95% 变红，或者按当前速度**会在重置前用完**。
  - 速度优先按最近两小时计算；不足两小时则按本周期内的平均速度。
  - 额度进度条会和匀速使用对比：暗绿（上面的 `▒`，浅色主题下是浅绿）是按时间该用到但还没用的，也就是富余量；红色是超出匀速的部分。不想要可以把 `paceMark` 设为 `false`。
- **会话行**（灰色）：
  - 会话时长和对话轮数。
  - 正在运行的后台任务数。
  - 提示缓存命中率和剩余有效期（最后 5 分钟变黄）；缓存过期时显示"缓存已过期"。
  - 按 token 计费时的预估费用。
  - 上一轮耗时。

除了进度条、模型名和增删行数，其余内容都是灰色，只有需要注意的数字才会变色。进度条平时是绿色，超过警告阈值变黄，超过严重阈值变红。

## 窄窗口

每一行都会按终端宽度收缩，不会折行。窗口变窄时，先去掉最不重要的内容：

- **上下文行**：先去掉模型名，再去掉上一轮增量，最后去掉压缩相关信息。
- **额度行**：
  1. 名称换成短名（`5小时`、`本周`、`Fable`）。
  2. 有用完预测的额度只保留预测，不显示重置时间。
  3. 缩短进度条，还不够就去掉。
- **会话行**：先去掉上一轮耗时，再去掉对话轮数。
- **仓库行**：先去掉改动，再去掉未推送的提交，分支名留到最后。

## 每轮结束行

每轮回答结束时，结束行下面会多一行，显示这一轮的花费、输出速度、token 用量和一个复制按钮：

```
✻ Baked for 1m 8s
  花费: $0.42 · 平均 98 tok/s · ↑in 9.1k ↓out 5.3k     ⧉
```

- **复制**：全屏模式的终端里，点 **⧉** 把这一轮的回答复制到剪贴板，复制成功后图标变成 `✓ 已复制`。普通模式下鼠标点击传不到这里，这一行会显示 `⧉ /copy`，用 Claude Code 自带的 `/copy` 复制最新的回答。
- **花费**：按这一轮里会话费用的增长计算；订阅用户看到的是估算值。`showCost` 设为 `never` 时不显示。
- **输出速度**：这一轮的输出 token ÷ 请求耗时，包含等待首个 token 的时间，不含工具执行和子 agent。一轮有多次请求时标明"平均"，只调用工具、没有文字的请求也算在内。50 及以上为绿色，20 到 50 为黄色，低于 20 为红色（可用 `speedWarn`、`speedCritical` 按你的模型和服务商调整）；这一轮不足 100 token 时用灰色，因为时间几乎都花在等待上，数字参考意义不大。
- **token 用量**：↑ 是新输入（缓存里没有的部分），↓ 是输出，包含子 agent。从缓存读取的输入不算在内：它很便宜，而且每次请求都会把整个对话重新计一遍。问题很小而 ↑ 很大，通常说明缓存过期了。
- **每段回复的速度**：一轮里的每段文字下面都有一行速度，是写出这段文字的那次请求的速度。只调用工具、没有文字的请求不显示；一轮只有一段回复时，只在结束行显示。不想要可以把 `replySpeed` 设为 `false`。
- **金额颜色**：小于 $0.50 绿色，$0.50 起黄色，$2 起红色（可用 `costWarn`、`costCritical` 调整）。
- **为什么贵**：花费不是绿色时，后面会写出钱主要花在哪：
  - `子 agent 占 56%`：子 agent 干的活。
  - `缓存过期，重读 180k`：对话已不在提示缓存里，要重新发送一遍；也可能是`换了模型`、`换了 effort` 或`缓存失效`。
  - 只在红色时显示：`40 次请求，每次带 300k 上下文`（对话太长，每次请求都要带上，可以 `/compact` 或新开会话）、`新读入 250k`、`主要是输出`。

  没有哪项占到 40%，或者窗口太窄时不显示。占比是按 token 数和官方价格比例估算的。不想要可以把 `costReason` 设为 `false`。
- **后台子 agent**：它们全部完成后的那一行，从启动它们的那一轮算起，所以包含它们的花费。
- 只有 mod 加载之后结束的轮次才有这一行，保留最近 200 轮。不想要可以把 `turnFooter` 设为 `false`。

## 提醒

- **额度恢复**：一个到达严重阈值的额度重置后，会弹出系统通知。等额度时不用一直盯着终端。
- **弹窗提醒**：以下情况各提醒一次：
  - 额度超过警告阈值或严重阈值。
  - 上下文超过阈值，同时提示可以 `/compact`。
  - 会话空闲、提示缓存即将过期之前。

## 命令

- **`/gauge-view`**：切换显示方式。
  - 不带参数时依次切换：**完整显示** → **只显示额度**（只有额度那一行）→ **关闭**。
  - 也可以直接指定，例如 `/gauge-view limits`。
  - 选择会跨会话保留；Claude 正在回答时也能切换。
- **`/gauge-lang`**：切换显示语言。
  - 不带参数时切换到下一种语言。
  - 也可以直接指定：`/gauge-lang zh`、`/gauge-lang en`；`/gauge-lang auto` 恢复跟随 Claude Code 的语言。
  - 选择会跨会话保留，优先于 `language` 设置项。
- **`/gauge`**：查看详情，包括：
  - 上下文各部分的 token 占用。
  - 各额度的重置时间。
  - 提示缓存的有效期、上次未命中的原因和本会话命中率。
  - 预估费用。
- **`/gauge-history`**：查看最近 7 天的花费，按天、按项目、按模型列出：

  ```
  按天
  12-28  周一  ■■■■         $8.20  ↑in 410k ↓out 62k   缓存命中 93%
  12-29  周二  ■■■■■■■■■■  $21.35  ↑in 1.1M ↓out 148k  缓存命中 95%
  12-30  今天  ■■■■■■      $12.40  ↑in 620k ↓out 88k   缓存命中 91%

  按项目
  web  $30.10  72%  ↑in 1.5M ↓out 210k  缓存命中 95%
  api  $11.85  28%  ↑in 630k ↓out 88k   缓存命中 90%

  按模型
  Opus 5.6   $41.10  98%  ↑in 1.7M ↓out 270k  缓存命中 94%
  Haiku 5.5   $0.85   2%  ↑in 430k ↓out 28k   缓存命中 81%
  ```

  - `/gauge-history 30` 看更多天，最多 90 天（记录也只保留这么久）；`/gauge-history clear` 清空记录。
  - 本机的所有会话都计入，包括 `claude -p` 和子 agent。从装上这个 mod 时开始记，之前的用量补不回来。git worktree 算在它所属的仓库里。
  - `缓存命中`是从提示缓存读取的输入占全部输入的比例，这部分便宜得多；列表上方还有总命中率，以及读取、写入、未走缓存的 token 数。哪个模型或项目的命中率低，就是可以省钱的地方。
  - 花费是 Claude Code 自己的估算，和 `/cost` 一致，不是账单；订阅额度内的用量不单独计费。花费包含 Claude Code 自己在后台发的少量请求；token 和缓存命中只统计对话和子 agent，所以 `/cost` 里的 token 会多一些。
  - 记录只保存在本机。不想要可以把 `history` 设为 `false`。

## 数据来源

上下文、5 小时和 7 天额度、缓存和费用，都来自 Claude Code 本身（`$.session.usage()` 和 `session.measure` 事件）。

Fable 这类按模型计的每周额度，Claude Code 不提供给 mod。所以本插件会调用 Claude Code 的 `/usage` 所用的同一个接口（`api.anthropic.com/api/oauth/usage`）：

- **读取登录令牌**：从你本机读取 Claude Code 的登录令牌，位置是 macOS 钥匙串里的 `Claude Code-credentials`，或 `~/.claude/.credentials.json`。
- **只发给官方接口**：令牌只发送到 `api.anthropic.com`。
- **请求频率**：使用时最多每分钟一次，其余时间每 5 分钟一次。这是所有打开的会话加起来的次数，结果共用。被限流（429）时 30 秒后重试，连续被限流则每次等待加倍，最长 5 分钟。
- **接口失效时**：这个接口没有公开文档，可能会变。请求失败或被限流时，先沿用上一次的结果，超过一小时就不再显示按模型计的额度，不影响其他功能。
- **关闭**：把 `modelLimits` 设置为 `false`。
- **不走订阅计费时不请求**：使用 Bedrock、Vertex、Foundry、API key、key helper 或网关时，只显示 Claude Code 自己提供的数据：上下文、缓存、费用、速度和 token。
- **自定义配置目录**：设置了 `CLAUDE_CONFIG_DIR` 时，只读取该目录下的 `.credentials.json`，因为默认的钥匙串条目可能属于另一个账号；没有这个文件就不显示按模型计的额度。

除此之外没有任何数据离开你的电脑：没有统计，也不访问其他地址。发现安全问题请私下报告，方法见 [SECURITY.md](SECURITY.md#安全问题)。

## 兼容性

基于 Claude Code 的 mod 机制，在 2.1.346 上测试过。用量行在终端和桌面版都显示，每轮结束行只在终端显示。颜色取自当前主题，包括色盲和 16 色主题；设置了 `NO_COLOR` 时，进度条改用不同的方块区分。测试在 Linux、macOS 和 Windows 上运行。

## 设置

在 `/config` 里修改（安装时也可以设置）：

| 设置项 | 默认值 | 说明 |
| --- | --- | --- |
| `limitWarn` | 80 | 额度警告阈值，% |
| `limitCritical` | 95 | 额度严重阈值，% |
| `contextWarn` | 85 | 上下文警告阈值，% |
| `modelLimits` | true | 显示按模型计的每周额度（会读取本机登录令牌，见上文） |
| `cacheWarnSeconds` | 60 | 缓存过期前多少秒提醒；0 表示关闭 |
| `toasts` | true | 显示弹窗提醒 |
| `resetNotify` | true | 到达严重阈值的额度重置后发系统通知 |
| `showCost` | auto | `auto`（仅按 token 计费时显示）、`always`、`never` |
| `barWidth` | 8 | 进度条格数；0 表示只显示百分比 |
| `barStyle` | block | `block` █、`shade` ▰▱、`line` ━、`dots` ●○ |
| `paceMark` | true | 额度进度条和匀速使用对比：暗绿为富余，红色为超出 |
| `language` | auto | `auto`（跟随 Claude Code 语言，其次是系统区域设置）、`zh`、`en` |
| `refreshSeconds` | 30 | 两轮对话之间倒计时的刷新间隔（秒） |
| `speedWarn` | 50 | 输出速度低于它显示黄色，tok/s |
| `speedCritical` | 20 | 输出速度低于它显示红色，tok/s |
| `costWarn` | 0.5 | 一轮花费达到它显示黄色，美元 |
| `costCritical` | 2 | 一轮花费达到它显示红色，美元 |
| `costReason` | true | 花费较高时说明原因 |
| `history` | true | 记录每天的花费和 token，供 `/gauge-history` 查看，只保存在本机 |
| `showRepo` | true | 显示仓库、分支、未提交的改动和未推送的提交 |
| `showSession` | true | 显示会话行 |
| `showLastTurn` | true | 显示上一轮的增量和耗时 |
| `turnFooter` | true | 在每轮结束行显示花费、输出速度、token 用量和 ⧉ 复制按钮 |
| `replySpeed` | true | 在每段回复下面显示输出速度 |

## 安装

在 Claude Code 终端会话的输入框里运行：

```
/plugin install cc-cockpit --marketplace junwen-lu/cc-cockpit
```

提示是否添加 marketplace 时输入 `y`，然后选择安装范围（第一个是用户范围）。

也可以在命令行里安装：

```
claude plugin install cc-cockpit --marketplace junwen-lu/cc-cockpit
```

以前装的是 `usage-gauge`（0.15.0 之前的名字）？更新一下 marketplace，下次打开会话就会换成 `cc-cockpit`；没显示的话运行 `/reload-plugins`。已记录的历史会从头开始。

```
claude plugin marketplace update usage-gauge
```

桌面版里，点输入框旁边的 +，进入 Plugins，用 `junwen-lu/cc-cockpit` 添加 marketplace，然后添加插件。

## 开发

```
claude --plugin-dir ./
claude plugin validate .
claude plugin test .
```

代码结构和添加语言的方法见 [CONTRIBUTING.md](CONTRIBUTING.md)（英文）。

## 更新记录

见 [CHANGELOG.md](CHANGELOG.md)（英文）。

## 许可证

MIT
