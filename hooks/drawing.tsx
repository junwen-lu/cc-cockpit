import { atom, read, update } from 'claude-code'
import type { On, Timer } from 'claude-code'

import { readPace } from './gauge'
import { STRINGS } from './i18n'
import { goTo, wayHere, wentText } from './jump'
import { barPieces, COLOR, layout, shownName, shownNotes, type Fit, type Item, type Part } from './layout'
import { drawReply, speedUnder, waitForAgents } from './speed'
import { cfg, readAccount, readActivity, readLang, readLastTurn, readSnap, readView } from './state'
import { cells, GAP, SEP, speedSeg, tokens, usdColor, usdText, whyText } from './text'
import { isRunning, turnOf } from './turns'

/** The end line whose answer was last copied, drawn as copied. */
const copiedLine = atom({ plugin: 'cc-cockpit', key: 'copied' } as const, null as string | null)
/** How long a line reads as copied before its button is back. */
const COPIED_MS = 2000
let copiedTimer: Timer | undefined

/** What the mod draws: a line under each turn's end line and each reply, and the gauges under the prompt. */
export function draw(on: On): void {
  // Each turn's end line ("Baked for 3s"): what the turn cost and a button that
  // copies its answer. The line names no turn, so its duration finds it.
  on('ui.render', { component: 'TurnDuration' }, async ($, e, next) => {
    const line = await next(e)
    if (e.props.waitingFor && isRunning()) waitForAgents()
    if (!cfg.turnFooter || e.surface !== 'terminal' || e.props.waitingFor) return line
    const id = e.requestId
    const turn = await turnOf($, id, e.props.durationMs)
    if (!turn) return line
    const t = STRINGS[await readLang($)]
    const usd = turn.usd !== undefined && turn.usd > 0 && cfg.showCost !== 'never' ? turn.usd : undefined
    const answer = turn.answer
    const ran = turn.tps !== undefined ? speedSeg({ tps: turn.tps, isShort: turn.isShort }, cfg) : undefined
    // The reason goes when the line would not fit with it; a line cut or wrapped says less.
    const words = usd !== undefined && turn.why ? whyText(turn.why, await readLang($)) : ''
    const rest = [
      usd !== undefined ? t.turnCost + usdText(usd) : '',
      ran ? (turn.isAverage ? t.average : '') + ran.text : '',
      turn.used ? `↑in ${tokens(turn.used.input)} ↓out ${tokens(turn.used.output)}` : '',
    ].filter(Boolean)
    const taken = cells([...rest, answer ? t.copiedMark : ''].filter(Boolean).join(SEP) + words) + 2
    const why = taken <= (e.viewport?.columns ?? Infinity) ? words : ''
    const { Box, Button, Text } = $.ui.resolve(e)
    // A click reaches a Button only in the fullscreen terminal; on the main
    // screen the line points to /copy, which copies the latest answer.
    const isClickable = e.viewport?.isFullscreen === true
    const isCopied = (await read($, copiedLine)) === id
    // A line of its own under the end line, lined up with its text.
    return (
      <Box flexDirection="column">
        {line}
        <Box flexDirection="row" paddingLeft={2}>
          {usd !== undefined && <Text dimColor>{t.turnCost}</Text>}
          {usd !== undefined && <Text color={usdColor(usd, cfg)}>{usdText(usd)}</Text>}
          {why && <Text dimColor>{why}</Text>}
          {usd !== undefined && ran && <Text dimColor>{SEP}</Text>}
          {ran && turn.isAverage && <Text dimColor>{t.average}</Text>}
          {ran && (ran.color ? <Text color={ran.color}>{ran.text}</Text> : <Text dimColor>{ran.text}</Text>)}
          {turn.used && (
            <Text dimColor>
              {usd !== undefined || ran ? SEP : ''}↑in {tokens(turn.used.input)} ↓out {tokens(turn.used.output)}
            </Text>
          )}
          {rest.length > 0 && answer && <Text dimColor>{SEP}</Text>}
          {answer && isClickable && (
            <Button
              key={`copy:${id}`}
              plain
              dimColor={!isCopied}
              label={isCopied ? t.copiedMark : t.copy}
              onPress={async press => {
                const done = await $.ui.copy({ text: answer, surface: press.surface })
                if (!done.isCopied) return void (await $.ui.toast(t.copyFailed(done.reason)))
                // The mark on the line says it; after a moment the button is back, to copy again.
                await update($, copiedLine, () => id)
                copiedTimer?.cancel()
                copiedTimer = $.clock.after(COPIED_MS, () => void update($, copiedLine, at => (at === id ? null : at)).catch(() => undefined))
              }}
            >
              {isCopied ? <Text color="success">{t.copiedMark}</Text> : t.copy}
            </Button>
          )}
          {answer && !isClickable && <Text dimColor>{t.copyHint}</Text>}
        </Box>
      </Box>
    )
  }).catch(($, e, next) => next(e))

  // Under each reply, the speed of the request that wrote it.
  on('ui.render', { component: 'AssistantMessage' }, async ($, e, next) => {
    const drawn = await next(e)
    if (!cfg.replySpeed || e.surface !== 'terminal' || e.props.isSummary) return drawn
    const id = e.requestId
    drawReply(id, e.props.text)
    const own = await speedUnder($, id)
    if (!own) return drawn
    const seg = speedSeg(own, cfg)
    const { Box, Text } = $.ui.resolve(e)
    return (
      <Box flexDirection="column">
        {drawn}
        <Box paddingLeft={2}>
          {seg.color ? <Text color={seg.color}>{seg.text}</Text> : <Text dimColor>{seg.text}</Text>}
        </Box>
      </Box>
    )
  }).catch(($, e, next) => next(e))

  // The lines under the prompt's hint line: the repository, the context, the limits, the session, the other sessions.
  on('ui.render', { component: 'PromptHint' }, async ($, e, next) => {
    const hint = await next(e)
    if (e.surface === 'desktop' && !cfg.showOnDesktop) return hint
    const s = await readSnap($)
    if (!s) return hint
    const { Box, Button, Text } = $.ui.resolve(e)
    const lang = await readLang($)
    const l = layout(
      s,
      { ...cfg, lang },
      await readAccount($),
      await readActivity($),
      await readLastTurn($),
      e.viewport?.columns,
      await readView($),
      await readPace($),
    )
    if (!l.context && [l.limits, l.other, l.repo, l.peers].every(x => x.length === 0)) return hint

    // Without colour only the glyphs tell a bar's cells apart, so a bar that has one kind takes blocks.
    const isPlain = !!(await $.env.get('NO_COLOR').catch(() => undefined))
    const style = isPlain && l.style === 'line' ? 'block' : l.style
    // The theme's quiet green: dark on a dark screen, pale on a light one. In light-ansi it
    // is the green of the used cells.
    const theme = await $.settings.read({ key: 'theme' }).catch(() => undefined)
    const spare = theme === 'light-ansi' ? 'diffAddedWord' : 'diffAdded'

    const gauge = (item: Item, f: Fit) => {
      const { forecast, note } = shownNotes(item, f)
      const isCalm = item.level === 'ok'
      return (
        <Text>
          <Text dimColor>{shownName(item, f)} </Text>
          {barPieces(item.percent, f.bar, style, item.even).map(p => {
            const isBlock = style === 'block'
            const empty = isBlock ? 'subtle' : 'inactive'
            const color = { used: COLOR[item.level], over: 'error', spare, empty }[p.kind]
            // Blocks are drawn as squares, as tall as the text: full blocks fill the row
            // and touch the bar above.
            return <Text color={color}>{isBlock && !isPlain ? '■'.repeat(p.text.length) : p.text}</Text>
          })}
          {f.bar > 0 && <Text> </Text>}
          {isCalm ? <Text>{item.percent}%</Text> : <Text color={COLOR[item.level]}>{item.percent}%</Text>}
          {forecast && <Text color={item.isSoon ? 'error' : 'warning'}> {forecast}</Text>}
          {forecast && note && <Text dimColor>{SEP}</Text>}
          {note && (
            <Text color={isCalm ? undefined : COLOR[item.level]} dimColor={isCalm}>
              {forecast ? '' : ' '}
              {note}
            </Text>
          )}
        </Text>
      )
    }
    const parts = (list: readonly Part[], lead: boolean) =>
      list.map((part, i) => (
        <Text>
          {(lead || i > 0) && <Text dimColor>{SEP}</Text>}
          {part.segs.map(seg =>
            seg.color ? <Text color={seg.color}>{seg.text}</Text> : <Text dimColor={seg.dim}>{seg.text}</Text>,
          )}
        </Text>
      ))

    // A part of the other sessions' line leads to one of them, where a press is heard (the
    // fullscreen terminal) and this terminal can be told to show it.
    const canGo = l.peers.some(p => p.to) && e.surface === 'terminal' && e.viewport?.isFullscreen === true && (await wayHere($)) !== undefined
    const go = async (id: string) => {
      const to = (await readActivity($)).peers?.find(p => p.id === id)
      const went = to ? await goTo($, to) : undefined
      if (to && went && !went.isThere) await $.ui.toast(wentText(went, to, lang))
    }
    const peers = l.peers.flatMap((part, i) => {
      const segs = part.segs.map(seg => (seg.color ? <Text color={seg.color}>{seg.text}</Text> : <Text dimColor={seg.dim}>{seg.text}</Text>))
      const to = canGo ? part.to : undefined
      const drawn = to ? (
        <Button key={`go:${to}`} plain hover={{ scope: `go:${to}`, underline: true }} onPress={() => go(to)}>
          {segs}
        </Button>
      ) : (
        <Text>{segs}</Text>
      )
      return i > 0 ? [<Text dimColor>{SEP}</Text>, drawn] : [drawn]
    })

    return (
      <Box flexDirection="column">
        {hint}
        {l.repo.length > 0 && <Box flexWrap="wrap">{parts(l.repo, false)}</Box>}
        {l.context && (
          <Box flexWrap="wrap">
            {gauge(l.context, { isShort: false, notes: 'all', bar: l.ctxBar })}
            {parts(l.contextInfo, true)}
          </Box>
        )}
        {l.limits.length > 0 && (
          <Box flexWrap="wrap" columnGap={GAP.length}>
            {l.limits.map(item => gauge(item, l.fit))}
          </Box>
        )}
        {l.other.length > 0 && <Box flexWrap="wrap">{parts(l.other, false)}</Box>}
        {l.peers.length > 0 && <Box flexWrap="wrap">{peers}</Box>}
      </Box>
    )
  })
}
