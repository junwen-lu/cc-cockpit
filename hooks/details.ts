import type { Account, Activity, Snapshot, Turn } from '../types'
import type { Config } from './config'
import { allLimits, hitRate, nameOf, resetSpan } from './figures'
import { evenPercent } from './forecast'
import { span, spent, STRINGS } from './i18n'
import { costText, modelName, signed, tokens } from './text'

function clock(iso: string, days: readonly string[]): string {
  const d = new Date(iso)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${days[d.getDay()]} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/** The /gauge report, as Markdown. */
export function details(
  s: Snapshot,
  c: Config,
  categories: readonly { name: string; tokens: number }[],
  missCauses: readonly string[] | undefined,
  a?: Account | null,
  act?: Activity | null,
  turn?: Turn | null,
): string {
  const D = STRINGS[c.lang].details
  const limits = allLimits(s, a)
  const lines: string[] = [D.title, '']
  const row = (name: string, text: string) => lines.push(`- **${name}**${D.colon}${text}`)
  if (act?.model) row(D.model, modelName(act.model))
  if (s.ctx !== undefined) {
    row(D.context, `${s.ctx}%${s.ctxTokens !== undefined ? `${D.comma}${D.tokensOf(tokens(s.ctxTokens), tokens(s.ctxWindow))}` : ''}`)
    for (const cat of categories.filter(x => x.tokens > 0)) lines.push(`  - ${cat.name}: ${tokens(cat.tokens)}`)
    if (act?.compactAt !== undefined && s.ctxTokens !== undefined) {
      const left = act.compactAt - s.ctxTokens
      row(D.compaction, D.compactAt(tokens(act.compactAt), left > 0 ? tokens(left) : undefined))
    }
  } else {
    row(D.context, D.noReading(tokens(s.ctxWindow)))
  }
  if (limits.length === 0) row(nameOf({ kind: 'five_hour' }, c.lang), D.noLimits)
  for (const l of limits) {
    const when = l.resetsAt ? D.resets(clock(l.resetsAt, D.days), resetSpan(l, s.at, c.lang)) : ''
    const even = evenPercent(l, s.at)
    row(nameOf(l, c.lang), `${D.used(l.percent)}${even === undefined ? '' : D.even(even)}${when}`)
  }
  if (s.cache) {
    const left = s.cache.isWarm && s.cache.expiresAt !== undefined ? s.cache.expiresAt - s.at : 0
    const state = left > 0 ? D.warm(span(left, c.lang)) : D.cold
    row(D.cache, `${state} (TTL ${s.cache.ttl})${missCauses?.length ? D.miss(missCauses.join(', ')) : ''}`)
  }
  const hit = act ? hitRate(act.input) : undefined
  if (act && hit !== undefined) {
    const i = act.input
    row(D.hit, D.hitLine(hit, tokens(i.cacheRead), tokens(i.cacheWrite), tokens(i.fresh)))
  }
  if (act && (act.turns > 0 || act.tools > 0)) row(D.session, D.sessionLine(act.turns, act.tools, act.agents))
  if (turn) {
    const t = turn.tokens
    const tok = t ? D.lastTok(tokens(t.input + t.cacheRead + t.cacheWrite), tokens(t.cacheRead), tokens(t.output)) : ''
    const ctx = turn.ctxDelta !== undefined ? D.lastCtx(signed(turn.ctxDelta)) : ''
    row(D.last, D.lastLine(spent(turn.durationMs, c.lang), turn.tools, ctx, tok))
  }
  if (s.usd !== undefined) row(D.cost, `${costText(s)}${s.limits.length > 0 ? D.costSub : D.costApi}`)
  return lines.join('\n')
}
