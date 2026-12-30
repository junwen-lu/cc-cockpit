export type Lang = 'zh' | 'en'

/** Picks the language: an explicit one, else Claude Code's `language` setting, else the locale. */
/**
 * The language `/gauge-lang` asks for: `zh`, `en`, `auto` (follow the
 * settings again), or, with no argument, the other one of the two.
 */
export function nextLang(current: Lang, arg: string): Lang | 'auto' | undefined {
  const a = arg.trim().toLowerCase()
  if (a === '') return current === 'zh' ? 'en' : 'zh'
  if (['zh', 'cn', 'chinese', '中文', '简体中文'].includes(a)) return 'zh'
  if (['en', 'english', '英文'].includes(a)) return 'en'
  if (a === 'auto' || a === '自动') return 'auto'
  return undefined
}

export function pickLang(option: unknown, setting: unknown, locale: string | undefined): Lang {
  if (option === 'zh' || option === 'en') return option
  const s = typeof setting === 'string' ? setting.toLowerCase() : ''
  if (/[一-鿿]/.test(s) || s.startsWith('zh') || s.includes('chinese')) return 'zh'
  if (s) return 'en'
  return locale?.toLowerCase().startsWith('zh') ? 'zh' : 'en'
}

function parts(ms: number): { d: number; h: number; m: number; s: number } {
  const sec = Math.max(0, Math.round(ms / 1000))
  return { d: Math.floor(sec / 86400), h: Math.floor((sec % 86400) / 3600), m: Math.floor((sec % 3600) / 60), s: sec % 60 }
}

/** A span to a reset or an expiry, coarse: "1天4小时", "3小时30分", "12分" / "1d4h", "3h30m", "12m". */
export function span(ms: number, lang: Lang): string {
  // Round up to the minute, so a reset is never shown sooner than it is.
  const { d, h, m, s } = parts(ms >= 60_000 ? Math.ceil(ms / 60_000) * 60_000 : ms)
  // From three hours on, minutes only clutter: round up to the hour.
  const hh = h + (h >= 3 && m > 0 ? 1 : 0)
  const mm = h >= 3 ? 0 : m
  if (lang === 'zh') {
    if (d > 0) return `${d}天${h > 0 ? `${h}小时` : ''}`
    if (hh > 0) return `${hh}小时${mm > 0 ? `${mm}分` : ''}`
    if (m > 0) return `${m}分钟`
    return `${s}秒`
  }
  if (d > 0) return `${d}d${h > 0 ? `${h}h` : ''}`
  if (hh > 0) return `${hh}h${mm > 0 ? `${String(mm).padStart(2, '0')}m` : ''}`
  if (m > 0) return `${m}m`
  return `${s}s`
}

/** A length of time already spent, precise: "2分24秒", "45秒", "1小时3分" / "2m24s". */
export function spent(ms: number, lang: Lang): string {
  const { d, h, m, s } = parts(ms)
  const hours = d * 24 + h
  if (lang === 'zh') {
    if (hours > 0) return `${hours}小时${m}分`
    if (m > 0) return `${m}分${s}秒`
    return `${s}秒`
  }
  if (hours > 0) return `${hours}h${String(m).padStart(2, '0')}m`
  if (m > 0) return `${m}m${String(s).padStart(2, '0')}s`
  return `${s}s`
}

const ZH = {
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
  session: '会话',
  turns: (n: number) => `${n}轮对话`,
  agents: (n: number) => `${n}个后台任务运行中`,
  cacheHit: (p: number) => `缓存命中 ${p}%`,
  cacheCold: '缓存已过期',
  cacheLeft: (t: string) => `（剩 ${t}）`,
  lastTurn: '上一轮',
  turnCost: '花费: ',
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
  langUnknown: (arg: string) => `没有「${arg}」这个语言，可用 zh、en、auto。`,
}

const EN: typeof ZH = {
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
  session: 'Session',
  turns: (n: number) => `${n} ${n === 1 ? 'turn' : 'turns'}`,
  agents: (n: number) => `${n} background ${n === 1 ? 'task' : 'tasks'} running`,
  cacheHit: (p: number) => `cache hits ${p}%`,
  cacheCold: 'cache expired',
  cacheLeft: (t: string) => ` (${t} left)`,
  lastTurn: 'last turn',
  turnCost: 'cost: ',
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
  langUnknown: (arg: string) => `Unknown language "${arg}". Use zh, en or auto.`,
}

export const STRINGS: Record<Lang, typeof ZH> = { zh: ZH, en: EN }
