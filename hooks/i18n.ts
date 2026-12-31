/**
 * Every word the gauge shows, by language. To add a language: write its entry in
 * `STRINGS`, typed `Strings`, so the type check lists what is missing, and add its
 * code to `lang` in `types/index.d.ts` and to `language`'s options in
 * `.claude-plugin/plugin.json`.
 */

type Parts = { d: number; h: number; m: number; s: number }

const pad = (n: number): string => String(n).padStart(2, '0')

const EN = {
  /** What `/gauge-lang` and Claude Code's `language` setting may call it, lower case. */
  names: ['en', 'english', '英文'],
  /** A span to come: days and hours, hours and minutes, or one unit. */
  span: ({ d, h, m, s }: Parts): string =>
    d > 0 ? `${d}d${h > 0 ? `${h}h` : ''}` : h > 0 ? `${h}h${m > 0 ? `${pad(m)}m` : ''}` : m > 0 ? `${m}m` : `${s}s`,
  /** A time already spent, to the second under an hour. */
  spent: ({ h, m, s }: Omit<Parts, 'd'>): string => (h > 0 ? `${h}h${pad(m)}m` : m > 0 ? `${m}m${pad(s)}s` : `${s}s`),
  /** Effort levels, by Claude Code's names for them. */
  effort: { low: 'Low', medium: 'Medium', high: 'High', xhigh: 'XHigh', max: 'Max' } as Record<string, string>,
  context: 'Context',
  five_hour: '5-hour',
  seven_day: 'Weekly',
  spend_limit: 'Spend',
  modelWeekly: (model: string) => `${model} weekly`,
  short: { five_hour: '5h', seven_day: 'Week', spend_limit: 'Spend' },
  resetsIn: (t: string) => `resets in ${t}`,
  runsOut: (t: string) => `runs out in ~${t}`,
  restored: (name: string) => `Claude ${name} limit has reset`,
  compactions: (n: number) => `compacted ${n}×`,
  repo: 'Repo',
  detached: (revision: string) => `detached ${revision}`.trim(),
  worktree: 'worktree',
  changed: (n: number) => `${n} ${n === 1 ? 'file' : 'files'} changed`,
  conflicts: (n: number) => `${n} ${n === 1 ? 'conflict' : 'conflicts'}`,
  unpushed: (n: number) => `${n} unpushed`,
  /** The other sessions: their line, the warning when one starts waiting, and the /gauge-sessions report. */
  peers: {
    label: 'Other sessions',
    waiting: (n: number) => `${n} waiting for you`,
    who: (names: readonly string[]) => `: ${names.join(', ')}`,
    busy: (n: number) => `${n} working`,
    idle: (n: number) => `${n} idle`,
    /** What one waits for, by Claude Code's names for it. */
    reasons: {
      'permission prompt': ' (a permission)',
      'input needed': ' (a question)',
      'dialog open': ' (a dialog)',
      'goal proposal': ' (a goal to confirm)',
      'sandbox request': ' (sandbox access)',
      'worker request': " (a subagent's request)",
    } as Record<string, string>,
    warn: (name: string, reason: string) => `Session "${name}" is waiting for you${reason}`,
    title: '**Other Claude sessions**',
    doing: { waiting: 'waiting for you', busy: 'working', idle: 'idle' },
    open: (t: string) => `open for ${t}`,
    background: (id: string) => `background ${id}`,
    howTo: 'A background session: `claude attach <id>` opens it, `claude rm <id>` takes it off the list and keeps its conversation.',
    none: 'No other sessions on this machine.',
    /** Going to one's terminal: `/gauge-sessions <number>`, or a click on the line. */
    howToGo: "`/gauge-sessions 1` switches to the first one's terminal; in the fullscreen view, so does a click on its part of the line under the prompt.",
    went: (name: string) => `Switched to "${name}".`,
    unknown: (arg: string) => `No session "${arg}". \`/gauge-sessions\` lists them.`,
    noWay: 'No way is known here to switch to another session from this terminal. In `/config`, set `jumpCommand` to a command that does.',
    noTerminal: (name: string, id: string | undefined) =>
      id ? `"${name}" runs in the background: \`claude attach ${id}\` opens it.` : `"${name}" has no terminal to switch to.`,
    notFound: (name: string) => `Could not find the terminal of "${name}" from here: it may be in another terminal program.`,
    notGone: (name: string, why: string) => `Could not switch to "${name}"${why ? `: ${why}` : ''}`,
    failed: 'Could not list the sessions: `claude agents --json` did not run. Is `claude` on your PATH?',
  },
  session: 'Session',
  justStarted: 'just started',
  turns: (n: number) => `${n} ${n === 1 ? 'turn' : 'turns'}`,
  agents: (n: number) => `${n} background ${n === 1 ? 'task' : 'tasks'} running`,
  cacheHit: (p: number) => `cache hits ${p}%`,
  cacheCold: 'cache expired',
  cacheLeft: (t: string) => ` (${t} left)`,
  lastTurn: 'last turn',
  turnCost: 'cost: ',
  /** Why a turn cost what it did, after the cost. */
  why: {
    open: ' (',
    close: ')',
    agents: (p: number) => `subagents ${p}%`,
    cache: {
      expired: (t: string) => `cache expired, ${t} cached again`,
      model: (t: string) => `model changed, ${t} cached again`,
      effort: (t: string) => `effort changed, ${t} cached again`,
      lost: (t: string) => `cache lost, ${t} cached again`,
    },
    context: (n: number, t: string) => `${n} ${n === 1 ? 'request' : 'requests'} × ${t} context`,
    input: (t: string) => `${t} new input`,
    output: 'mostly output',
  },
  average: 'avg ',
  copy: '⧉',
  copied: "Copied this turn's answer",
  copiedMark: '✓ copied',
  copyFailed: (why: string) => `Could not copy (${why})`,
  ctxUsed: (u: string, w: string) => `${u} / ${w} used`,
  ctxCompact: (t: string) => `${t} to auto-compact`,
  ctxGrew: (t: string) => `last turn ${t}`,
  limitWarn: (name: string, pct: number, reset: string) =>
    `Claude ${name} limit at ${pct}%${reset ? `, resets in ${reset}` : ''}`,
  ctxWarn: (pct: number) => `Context window ${pct}% full; consider /compact`,
  cacheExpiring: (s: number) => `Prompt cache expires in ${s}s; send a message to keep it warm`,
  views: { full: 'everything', limits: 'limits line only', off: 'hidden (type /gauge-view to bring it back)' },
  viewSet: (what: string) => `Usage gauge: ${what}.`,
  viewUnknown: (arg: string) => `Unknown view "${arg}". Use full, limits or off.`,
  langSet: (isAuto: boolean) => `Usage gauge language: English${isAuto ? ' (auto)' : ''}.`,
  langUnknown: (arg: string, known: readonly string[]) => `Unknown language "${arg}". Use ${known.join(', ')} or auto.`,
  /** The /gauge report. */
  details: {
    colon: ': ',
    comma: ', ',
    days: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
    title: '**Claude usage**',
    model: 'Model',
    context: 'Context',
    tokensOf: (u: string, w: string) => `${u} / ${w} tokens used`,
    noReading: (w: string) => `no reading yet (window ${w} tokens)`,
    compaction: 'Auto-compaction',
    compactAt: (at: string, left: string | undefined) => `at ${at} tokens${left ? ` (${left} to go)` : ' (due now)'}`,
    noLimits: 'none reported (not on a subscription, or no response yet)',
    used: (p: number) => `${p}% used`,
    even: (p: number) => ` (an even pace: ${p}%)`,
    resets: (when: string, left: string | undefined) => `, resets ${when}${left ? ` (in ${left})` : ''}`,
    cache: 'Prompt cache',
    warm: (left: string) => `warm, expires in ${left}`,
    cold: 'cold',
    miss: (c: string) => `; last miss: ${c}`,
    hit: 'Cache hit rate',
    hitLine: (p: number, r: string, w: string, f: string) => `${p}% this session (read ${r}, written ${w}, uncached ${f})`,
    session: 'Session',
    sessionLine: (turns: number, tools: number, agents: number) =>
      `${turns} turns, ${tools} tool calls${agents > 0 ? `, ${agents} background tasks running` : ''}`,
    last: 'Last turn',
    lastLine: (time: string, tools: number, ctx: string, tok: string) => `${time}, ${tools} tool calls${ctx}${tok}`,
    lastCtx: (d: string) => `, context ${d}`,
    lastTok: (i: string, c: string, o: string) => `, ${i} in (${c} cached), ${o} out`,
    cost: 'Cost',
    costSub: ' (estimate; usage inside a subscription is not billed)',
    costApi: ' (estimate, not your bill)',
  },
  /** The /gauge-history report. */
  history: {
    title: '**Claude usage history**',
    today: 'Today',
    lastDays: (n: number) => `Last ${n} days`,
    since: (day: string) => ` (recorded since ${day})`,
    cache: (p: number, read: string, written: string, fresh: string) => `${p}% (read ${read}, written ${written}, uncached ${fresh})`,
    byDay: 'By day',
    byProject: 'By project',
    byModel: 'By model',
    others: (n: number) => `${n} others`,
    note: (days: number) =>
      `Estimated at list prices, not your bill; usage inside a subscription is not billed. Kept on this machine only, for ${days} days. \`/gauge-history 30\` shows more days, \`/gauge-history clear\` erases it.`,
    none: 'No usage on record for these days. It is recorded from the first turn on, once this version is installed.',
    off: 'The usage history is off. Turn on the `history` setting to record it.',
    cleared: 'Usage history erased.',
    unknown: (arg: string) => `Unknown argument "${arg}". Give a number of days, or clear.`,
  },
}

export type Strings = typeof EN

const ZH: Strings = {
  names: ['zh', 'cn', 'chinese', '中文', '简体中文', '繁體中文'],
  span: ({ d, h, m, s }) =>
    d > 0 ? `${d}天${h > 0 ? `${h}小时` : ''}` : h > 0 ? `${h}小时${m > 0 ? `${m}分` : ''}` : m > 0 ? `${m}分钟` : `${s}秒`,
  spent: ({ h, m, s }) => (h > 0 ? `${h}小时${m}分` : m > 0 ? `${m}分${s}秒` : `${s}秒`),
  effort: { low: '低', medium: '中', high: '高', xhigh: '超高', max: '最高' },
  context: '上下文',
  five_hour: '5小时额度',
  seven_day: '本周额度',
  spend_limit: '消费额度',
  modelWeekly: (model: string) => `${model}本周`,
  short: { five_hour: '5小时', seven_day: '本周', spend_limit: '消费' },
  resetsIn: (t: string) => `${t}后重置`,
  runsOut: (t: string) => `约${t}后用完`,
  restored: (name: string) => `${name}已重置，可以继续用了`,
  compactions: (n: number) => `已压缩${n}次`,
  repo: '仓库',
  detached: revision => `不在分支上 ${revision}`.trim(),
  worktree: '工作树',
  changed: n => `已改 ${n} 个文件`,
  conflicts: n => `${n} 个冲突`,
  unpushed: n => `未推送 ${n} 个提交`,
  peers: {
    label: '其他会话',
    waiting: n => `${n} 个在等你`,
    who: names => `: ${names.join('、')}`,
    busy: n => `${n} 个在干活`,
    idle: n => `${n} 个空闲`,
    reasons: {
      'permission prompt': '（确认权限）',
      'input needed': '（回答问题）',
      'dialog open': '（处理弹窗）',
      'goal proposal': '（确认目标）',
      'sandbox request': '（确认沙箱权限）',
      'worker request': '（子 agent 的请求）',
    },
    warn: (name, reason) => `会话「${name}」在等你${reason}`,
    title: '**其他 Claude 会话**',
    doing: { waiting: '在等你', busy: '在干活', idle: '空闲' },
    open: t => `已开 ${t}`,
    background: id => `后台 ${id}`,
    howTo: '后台会话：`claude attach <编号>` 打开，`claude rm <编号>` 从列表移除（对话会保留）。',
    none: '本机没有其他会话。',
    howToGo: '`/gauge-sessions 1` 切到第一个会话所在的终端；全屏模式下，点输入框下面那一行里它所在的那一段也可以。',
    went: name => `已切到「${name}」。`,
    unknown: arg => `没有叫「${arg}」的会话。输入 \`/gauge-sessions\` 查看列表。`,
    noWay: '这个终端里没有已知的办法切到别的会话。可以在 `/config` 里把 `jumpCommand` 设成一条能切换的命令。',
    noTerminal: (name, id) => (id ? `「${name}」在后台运行：用 \`claude attach ${id}\` 打开。` : `「${name}」没有可以切过去的终端。`),
    notFound: name => `在这里找不到「${name}」所在的终端，它可能开在另一个终端程序里。`,
    notGone: (name, why) => `切到「${name}」失败${why ? `：${why}` : ''}`,
    failed: '读不到会话列表：`claude agents --json` 没有运行成功，请确认 `claude` 在 PATH 里。',
  },
  session: '会话',
  justStarted: '刚开始',
  turns: (n: number) => `${n}轮对话`,
  agents: (n: number) => `${n}个后台任务运行中`,
  cacheHit: (p: number) => `缓存命中 ${p}%`,
  cacheCold: '缓存已过期',
  cacheLeft: (t: string) => `（剩 ${t}）`,
  lastTurn: '上一轮',
  turnCost: '花费: ',
  why: {
    open: '（',
    close: '）',
    agents: p => `子 agent 占 ${p}%`,
    cache: {
      expired: t => `缓存过期，重读 ${t}`,
      model: t => `换了模型，重读 ${t}`,
      effort: t => `换了 effort，重读 ${t}`,
      lost: t => `缓存失效，重读 ${t}`,
    },
    context: (n, t) => `${n} 次请求，每次带 ${t} 上下文`,
    input: t => `新读入 ${t}`,
    output: '主要是输出',
  },
  average: '平均 ',
  copy: '⧉',
  copied: '已复制这一轮的回答',
  copiedMark: '✓ 已复制',
  copyFailed: (why: string) => `没能复制（${why}）`,
  ctxUsed: (u: string, w: string) => `已用 ${u} / ${w}`,
  ctxCompact: (t: string) => `距自动压缩 ${t}`,
  ctxGrew: (t: string) => `上一轮 ${t}`,
  limitWarn: (name: string, pct: number, reset: string) => `Claude ${name}已用 ${pct}%${reset ? `，${reset}后重置` : ''}`,
  ctxWarn: (pct: number) => `上下文已用 ${pct}%，可以考虑 /compact`,
  cacheExpiring: (s: number) => `提示缓存 ${s} 秒后过期，发条消息可以保持缓存`,
  views: { full: '完整显示', limits: '只显示额度', off: '已隐藏（输入 /gauge-view 恢复）' },
  viewSet: (what: string) => `用量显示：${what}。`,
  viewUnknown: (arg: string) => `没有「${arg}」这个视图，可用 full、limits、off。`,
  langSet: (isAuto: boolean) => `用量显示语言：中文${isAuto ? '（自动）' : ''}。`,
  langUnknown: (arg: string, known: readonly string[]) => `没有「${arg}」这个语言，可用 ${known.join('、')}、auto。`,
  details: {
    colon: '：',
    comma: '，',
    days: ['周日', '周一', '周二', '周三', '周四', '周五', '周六'],
    title: '**Claude 用量**',
    model: '模型',
    context: '上下文',
    tokensOf: (u: string, w: string) => `已用 ${u} / ${w} tokens`,
    noReading: (w: string) => `还没有读数（窗口 ${w} tokens）`,
    compaction: '自动压缩',
    compactAt: (at: string, left: string | undefined) => `到 ${at} tokens 时压缩${left ? `（还差 ${left}）` : '（即将压缩）'}`,
    noLimits: '没有额度数据（不是订阅账号，或还没有收到回复）',
    used: (p: number) => `已用 ${p}%`,
    even: (p: number) => `（匀速应为 ${p}%）`,
    resets: (when: string, left: string | undefined) => `，${when} 重置${left ? `（${left}后）` : ''}`,
    cache: '提示缓存',
    warm: (left: string) => `有效，${left}后过期`,
    cold: '已过期',
    miss: (c: string) => `；上次未命中原因：${c}`,
    hit: '缓存命中率',
    hitLine: (p: number, r: string, w: string, f: string) => `本会话 ${p}%（读取 ${r}，写入 ${w}，未走缓存 ${f}）`,
    session: '会话',
    sessionLine: (turns: number, tools: number, agents: number) =>
      `${turns} 轮对话，${tools} 次工具调用${agents > 0 ? `，${agents} 个后台任务运行中` : ''}`,
    last: '上一轮',
    lastLine: (time: string, tools: number, ctx: string, tok: string) => `${time}，${tools} 次工具调用${ctx}${tok}`,
    lastCtx: (d: string) => `，上下文 ${d}`,
    lastTok: (i: string, c: string, o: string) => `，输入 ${i}（其中缓存 ${c}），输出 ${o}`,
    cost: '花费',
    costSub: '（估算；订阅额度内的用量不单独计费）',
    costApi: '（估算，不是账单）',
  },
  history: {
    title: '**Claude 用量历史**',
    today: '今天',
    lastDays: n => `最近 ${n} 天`,
    since: day => `（从 ${day} 开始记录）`,
    cache: (p, read, written, fresh) => `${p}%（读取 ${read}，写入 ${written}，未走缓存 ${fresh}）`,
    byDay: '按天',
    byProject: '按项目',
    byModel: '按模型',
    others: n => `其他 ${n} 个`,
    note: days =>
      `按官方价格估算，不是账单；订阅额度内的用量不单独计费。只保存在本机，保留 ${days} 天。\`/gauge-history 30\` 看更多天，\`/gauge-history clear\` 清空。`,
    none: '这几天还没有用量记录。装上这个版本后，从第一轮对话开始记录。',
    off: '用量历史已关闭。打开 `history` 设置后开始记录。',
    cleared: '用量历史已清空。',
    unknown: arg => `不认识「${arg}」，可以填天数，或 clear。`,
  },
}

export const STRINGS = { en: EN, zh: ZH }
export type Lang = keyof typeof STRINGS
export const LANGS = Object.keys(STRINGS) as Lang[]

export const isLang = (v: unknown): v is Lang => typeof v === 'string' && Object.hasOwn(STRINGS, v)

/** The language called `name`: one of its names, or a locale of it ("zh_CN.UTF-8", "en-GB"). */
function langCalled(name: string): Lang | undefined {
  const s = name.trim().toLowerCase()
  const code = s.split(/[-_.@]/)[0] ?? ''
  return LANGS.find(l => STRINGS[l].names.includes(s)) ?? (isLang(code) ? code : undefined)
}

/**
 * The language `/gauge-lang` asks for: one by name, `auto` (follow the settings
 * again), or, with no argument, the next one.
 */
export function nextLang(current: Lang, arg: string): Lang | 'auto' | undefined {
  const a = arg.trim().toLowerCase()
  if (a === '') return LANGS[(LANGS.indexOf(current) + 1) % LANGS.length]
  if (a === 'auto' || a === '自动') return 'auto'
  return langCalled(a)
}

/**
 * The language to start in: the one chosen, else Claude Code's `language` setting,
 * else the locale's. English when there is none for it here.
 */
export function pickLang(option: unknown, setting: unknown, locale: string | undefined): Lang {
  if (isLang(option)) return option
  if (typeof setting === 'string' && setting.trim()) {
    return langCalled(setting) ?? LANGS.find(l => STRINGS[l].names.some(n => n.length > 2 && setting.toLowerCase().includes(n))) ?? 'en'
  }
  return (locale && langCalled(locale)) || 'en'
}

function parts(ms: number): Parts {
  const sec = Math.max(0, Math.round(ms / 1000))
  return { d: Math.floor(sec / 86400), h: Math.floor((sec % 86400) / 3600), m: Math.floor((sec % 3600) / 60), s: sec % 60 }
}

/** A span to a reset or an expiry, coarse: "1d4h", "3h30m", "12m" / "1天4小时", "3小时30分", "12分钟". */
export function span(ms: number, lang: Lang): string {
  // Round up to the minute, so a reset is never shown sooner than it is.
  const p = parts(ms >= 60_000 ? Math.ceil(ms / 60_000) * 60_000 : ms)
  // From three hours on, minutes only clutter: round up to the hour.
  return STRINGS[lang].span(p.d === 0 && p.h >= 3 ? { ...p, h: p.h + (p.m > 0 ? 1 : 0), m: 0 } : p)
}

/** A time gone by, coarse as `span` is, and rounded down: nothing is shown older than it is. */
export function elapsed(ms: number, lang: Lang): string {
  const p = parts(ms >= 60_000 ? Math.floor(ms / 60_000) * 60_000 : ms)
  // From three hours on, the whole hours.
  return STRINGS[lang].span(p.d === 0 && p.h >= 3 ? { ...p, m: 0 } : p)
}

/** A length of time already spent, precise: "2m24s", "45s", "1h03m" / "2分24秒", "45秒", "1小时3分". */
export function spent(ms: number, lang: Lang): string {
  const { d, h, m, s } = parts(ms)
  return STRINGS[lang].spent({ h: d * 24 + h, m, s })
}
