import type { PluginOptions } from 'claude-code'

import { isLang, type Lang } from './i18n'

export const BAR_STYLES = ['block', 'line', 'dots', 'shade'] as const
export type BarStyle = (typeof BAR_STYLES)[number]

/** The settings, as `.claude-plugin/plugin.json` declares them, and the language they come to. */
export type Config = {
  limitWarn: number
  limitCritical: number
  contextWarn: number
  modelLimits: boolean
  cacheWarnSeconds: number
  toasts: boolean
  showCost: 'auto' | 'always' | 'never'
  barWidth: number
  barStyle: BarStyle
  paceMark: boolean
  refreshSeconds: number
  /** Show the repository, its branch and what is not committed or pushed. */
  showRepo: boolean
  /** Show what the other sessions are doing, and warn when one starts waiting. */
  showOtherSessions: boolean
  /** The command that brings another session's terminal forward; empty for the ways known here. */
  jumpCommand: string
  /** Draw the lines under the prompt in the desktop app too. */
  showOnDesktop: boolean
  showSession: boolean
  showLastTurn: boolean
  turnFooter: boolean
  replySpeed: boolean
  speedWarn: number
  speedCritical: number
  costWarn: number
  costCritical: number
  costReason: boolean
  /** Keep each day's cost and tokens, for /gauge-history. */
  history: boolean
  resetNotify: boolean
  language: 'auto' | Lang
  lang: Lang
}

export const DEFAULTS: Config = {
  limitWarn: 80,
  limitCritical: 95,
  contextWarn: 85,
  modelLimits: true,
  cacheWarnSeconds: 60,
  toasts: true,
  showCost: 'auto',
  barWidth: 8,
  barStyle: 'block',
  paceMark: true,
  refreshSeconds: 30,
  showRepo: true,
  showOtherSessions: true,
  jumpCommand: '',
  showOnDesktop: true,
  showSession: true,
  showLastTurn: true,
  turnFooter: true,
  replySpeed: true,
  speedWarn: 50,
  speedCritical: 20,
  costWarn: 0.5,
  costCritical: 2,
  costReason: true,
  history: true,
  resetNotify: true,
  language: 'auto',
  lang: 'en',
}

function num(v: unknown, fallback: number, min: number, max: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback
}

export function readConfig(o: PluginOptions): Config {
  const cost = o.showCost
  return {
    limitWarn: num(o.limitWarn, DEFAULTS.limitWarn, 1, 100),
    limitCritical: num(o.limitCritical, DEFAULTS.limitCritical, 1, 100),
    contextWarn: num(o.contextWarn, DEFAULTS.contextWarn, 1, 100),
    modelLimits: typeof o.modelLimits === 'boolean' ? o.modelLimits : DEFAULTS.modelLimits,
    cacheWarnSeconds: num(o.cacheWarnSeconds, DEFAULTS.cacheWarnSeconds, 0, 3600),
    toasts: typeof o.toasts === 'boolean' ? o.toasts : DEFAULTS.toasts,
    showCost: cost === 'always' || cost === 'never' ? cost : 'auto',
    paceMark: typeof o.paceMark === 'boolean' ? o.paceMark : DEFAULTS.paceMark,
    barWidth: Math.round(num(o.barWidth, DEFAULTS.barWidth, 0, 40)),
    barStyle: BAR_STYLES.find(x => x === o.barStyle) ?? DEFAULTS.barStyle,
    refreshSeconds: num(o.refreshSeconds, DEFAULTS.refreshSeconds, 5, 600),
    showRepo: typeof o.showRepo === 'boolean' ? o.showRepo : DEFAULTS.showRepo,
    showOtherSessions: typeof o.showOtherSessions === 'boolean' ? o.showOtherSessions : DEFAULTS.showOtherSessions,
    jumpCommand: typeof o.jumpCommand === 'string' ? o.jumpCommand.trim() : DEFAULTS.jumpCommand,
    showOnDesktop: typeof o.showOnDesktop === 'boolean' ? o.showOnDesktop : DEFAULTS.showOnDesktop,
    showSession: typeof o.showSession === 'boolean' ? o.showSession : DEFAULTS.showSession,
    showLastTurn: typeof o.showLastTurn === 'boolean' ? o.showLastTurn : DEFAULTS.showLastTurn,
    turnFooter: typeof o.turnFooter === 'boolean' ? o.turnFooter : DEFAULTS.turnFooter,
    replySpeed: typeof o.replySpeed === 'boolean' ? o.replySpeed : DEFAULTS.replySpeed,
    speedWarn: num(o.speedWarn, DEFAULTS.speedWarn, 0, 10_000),
    speedCritical: num(o.speedCritical, DEFAULTS.speedCritical, 0, 10_000),
    costWarn: num(o.costWarn, DEFAULTS.costWarn, 0, 10_000),
    costCritical: num(o.costCritical, DEFAULTS.costCritical, 0, 10_000),
    costReason: typeof o.costReason === 'boolean' ? o.costReason : DEFAULTS.costReason,
    history: typeof o.history === 'boolean' ? o.history : DEFAULTS.history,
    resetNotify: typeof o.resetNotify === 'boolean' ? o.resetNotify : DEFAULTS.resetNotify,
    language: isLang(o.language) ? o.language : 'auto',
    lang: isLang(o.language) ? o.language : DEFAULTS.lang,
  }
}
