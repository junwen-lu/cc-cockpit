import type { EngineInterface, On } from 'claude-code'

import { details } from './details'
import { fetchAccount } from './endpoint'
import { take } from './gauge'
import { dayOf, historyText, readHistoryArg } from './history'
import { isLang, LANGS, nextLang, pickLang, STRINGS, type Lang } from './i18n'
import { layout, layoutText, nextView } from './layout'
import { clearHistory, keepHistory, readHistory } from './ledger'
import { goTo, pickPeer, wayHere, wentText } from './jump'
import { listPeers, peersText } from './peers'
import { cfg, configure, LANG_KEY, readAccount, readActivity, readLastTurn, readView, VIEW_KEY, writeLang, writeView } from './state'

/** The language the settings ask for, when no /gauge-lang choice overrides them. */
let autoLang: Lang = 'en'

/** The locale programs here follow: the first set of the three POSIX names. Windows sets none. */
async function localeOf($: EngineInterface): Promise<string | undefined> {
  return (await $.env.get('LC_ALL')) || (await $.env.get('LC_MESSAGES')) || (await $.env.get('LANG')) || undefined
}

/** Follows Claude Code's own language, unless one was chosen with /gauge-lang, in this session or an earlier one. */
export async function settleLanguage($: EngineInterface): Promise<void> {
  const setting = await $.settings.read({ key: 'language' }).catch(() => undefined)
  autoLang = pickLang(cfg.language, setting, await localeOf($))
  const chosen = await $.store.get(LANG_KEY)
  configure({ ...cfg, lang: isLang(chosen) ? chosen : autoLang })
}

export async function registerCommands($: EngineInterface): Promise<void> {
  await $.command.register({
    name: 'gauge',
    description: 'Show Claude usage in detail: context, rate limits, prompt cache, cost',
  })
  await $.command.register({
    name: 'gauge-view',
    description: 'Switch the usage gauges: full, limits only, or off (no argument cycles)',
    argumentHint: '[full|limits|off]',
    immediate: true,
  })
  await $.command.register({
    name: 'gauge-lang',
    description: 'Switch the language of the usage gauges (no argument takes the next one; auto follows settings)',
    argumentHint: `[${LANGS.join('|')}|auto]`,
    immediate: true,
  })
  await $.command.register({
    name: 'gauge-history',
    description: 'Show what recent days cost, by day, project and model (7 days; give a number for more, or clear)',
    argumentHint: '[days|clear]',
  })
  await $.command.register({
    name: 'gauge-sessions',
    description: 'List your other Claude Code sessions on this machine: which wait for you, which work, which are idle; with a number or a name, switch to that one\'s terminal',
    argumentHint: '[number|name]',
    immediate: true,
  })
}

const answer = (text: string) => ({ text, isTextDisplayOnly: true as const })

export function answerCommands(on: On): void {
  on('command.run', { command: 'gauge' }, async $ => {
    const u = await $.session.usage({ breakdown: 'summary' })
    await fetchAccount($).catch(() => undefined)
    const s = await take($, u, 'quiet')
    const a = await readAccount($)
    const act = await readActivity($)
    const turn = await readLastTurn($)
    const summary = layoutText(layout(s, cfg, a, act, turn))
    const categories = u.context.breakdown?.categories ?? []
    return answer(['```', ...summary, '```', '', details(s, cfg, categories, u.promptCache?.lastMissCauses, a, act, turn)].join('\n'))
  })

  on('command.run', { command: 'gauge-history' }, async ($, e) => {
    const H = STRINGS[cfg.lang].history
    const want = readHistoryArg(e.args)
    if (want === undefined) return answer(H.unknown(e.args.trim()))
    if (want === 'clear') {
      await clearHistory($)
      return answer(H.cleared)
    }
    if (!cfg.history) return answer(H.off)
    await keepHistory($).catch(() => undefined)
    const now = await $.clock.now()
    const { days, since } = await readHistory($, dayOf(now, want - 1))
    return answer(historyText(days, want, now, since, cfg.lang))
  })

  on('command.run', { command: 'gauge-sessions' }, async ($, e) => {
    const t = STRINGS[cfg.lang].peers
    const peers = await listPeers($).catch(() => undefined)
    if (!peers) return answer(t.failed)
    if (e.args.trim() === '') return answer(peersText(peers, await $.clock.now(), cfg.lang, (await wayHere($)) !== undefined))
    const to = pickPeer(peers, e.args)
    if (!to) return answer(t.unknown(e.args.trim()))
    return answer(wentText(await goTo($, to), to, cfg.lang))
  })

  on('command.run', { command: 'gauge-lang' }, async ($, e) => {
    const want = nextLang(cfg.lang, e.args)
    if (!want) return answer(STRINGS[cfg.lang].langUnknown(e.args.trim(), LANGS))
    const lang = want === 'auto' ? autoLang : want
    configure({ ...cfg, lang })
    if (want === 'auto') await $.store.delete(LANG_KEY)
    else await $.store.set(LANG_KEY, want)
    await writeLang($, lang)
    return answer(STRINGS[lang].langSet(want === 'auto'))
  })

  on('command.run', { command: 'gauge-view' }, async ($, e) => {
    const t = STRINGS[cfg.lang]
    const want = nextView(await readView($), e.args)
    if (!want) return answer(t.viewUnknown(e.args.trim()))
    await writeView($, want)
    await $.store.set(VIEW_KEY, want)
    return answer(t.viewSet(t.views[want]))
  })
}
