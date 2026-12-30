import type { EngineInterface, Register } from 'claude-code'

import { answerCommands, registerCommands, settleLanguage } from './commands'
import { readConfig } from './config'
import { draw } from './drawing'
import { fetchAccount, forgetAccount, IDLE_MS, openAccount } from './endpoint'
import { countAgents, countCompaction, estimateContext, refresh, syncModel, take } from './gauge'
import { closeLedger, countSpent, keepHistory, openLedger, startSpending } from './ledger'
import { chooseEffort, expectedEffort, followEffort, readModel, ultracodeOn } from './model'
import { followPeers } from './peers'
import { followRepo } from './repo'
import { expectReply, startReplies, timeReply } from './speed'
import { cfg, configure, readSnap, updateActivity, VIEW_KEY, writeLang, writeView } from './state'
import { countAgentUsd, countRequest, countTime, countTokens, endTurn, heldFor, keepLastTurn, startTurn } from './turns'

// After /clear or a resume, how long until the new session is there to read.
const REOPEN_MS = 200

const ignore = (): undefined => undefined

/**
 * The first figures of a session: at the start, and again after /clear or a resume, which
 * go on in this process with all the state empty.
 */
async function openSession($: EngineInterface): Promise<void> {
  await writeLang($, cfg.lang)
  // The view chosen in an earlier session.
  const kept = await $.store.get(VIEW_KEY)
  if (kept === 'full' || kept === 'limits' || kept === 'off') await writeView($, kept)
  // The window /context measures against (a compaction window may be smaller
  // than the model's), so the percent agrees with /context from the start.
  const first = await $.session.usage({ breakdown: 'summary' })
  openLedger(first.cost?.usd)
  const b = first.context.breakdown
  // The effort before the first request says it.
  await readModel($)
  const effort = await expectedEffort($)
  const ultracode = await ultracodeOn($)
  await updateActivity($, a => ({
    ...a,
    ...(b && {
      window: b.rawMaxTokens,
      compactAt: b.isAutoCompactEnabled ? b.autoCompactThreshold : undefined,
      model: a.model ?? b.modelLabel ?? b.model,
      estimate: b.totalTokens,
    }),
    effort: a.effort ?? effort,
    ultracode,
  }))
  await take($, first, 'seed')
  // Not waited for: the first turn is held until the session has started.
  void openAccount($).catch(ignore)
  void followRepo($).catch(ignore)
  void followPeers($).catch(ignore)
}

/** Between turns; opens the session first when it is not: its state is empty until then. */
async function tick($: EngineInterface): Promise<void> {
  if (!(await readSnap($))) await openSession($)
  await refresh($)
}

export const register: Register = (on, options) => {
  configure(readConfig(options))

  on('session.start', async ($, e, next) => {
    const result = await next(e)
    // Subagents from before this mod loaded are no turn's to come.
    await countAgentUsd($).catch(ignore)
    await settleLanguage($)
    // The gauges draw under the prompt; clear any status line an older
    // version of this mod left behind.
    $.ui.status(undefined)
    await registerCommands($)
    await openSession($)
    // Keep countdowns and the agent count fresh between turns.
    $.clock.every(cfg.refreshSeconds * 1000, () => {
      void tick($).catch(ignore)
      void countAgents($).catch(ignore)
      void followRepo($).catch(ignore)
      void followPeers($).catch(ignore)
      void fetchAccount($, IDLE_MS).catch(ignore)
      // A long turn, or subagents working on after one.
      void keepHistory($).catch(ignore)
    })
    return result
  })

  on('session.end', async ($, e, next) => {
    await keepHistory($).catch(ignore)
    closeLedger()
    const result = await next(e)
    // Once the next session has taken this one's place; no session.start fires for it.
    if (e.reason === 'clear' || e.reason === 'resume') $.clock.after(REOPEN_MS, () => void openSession($).catch(ignore))
    return result
  }).catch(($, e, next) => next(e))

  on('session.measure', async ($, e, next) => {
    await take($, e, 'warn')
    void estimateContext($).catch(ignore)
    void fetchAccount($).catch(ignore)
    return next(e)
  })

  on('turn.start', async ($, e, next) => {
    if (e.agentId !== undefined) return next(e)
    await countAgentUsd($).catch(ignore)
    const usd = (await $.session.usage()).cost?.usd
    startSpending(usd)
    startReplies(e.turnId)
    await startTurn($, e.turnId, usd)
    return next(e)
  }).catch(($, e, next) => next(e))

  on('tool.call', async ($, e, next) => {
    await updateActivity($, a => ({ ...a, tools: a.tools + 1 }))
    return next(e)
  }).catch(($, e, next) => next(e))

  on('turn.step', async function* ($, e, next) {
    if (e.agentId !== undefined) {
      const result = yield* next(e)
      countTokens(result.usage)
      // At each request: the engine drops the agent, and its cost, once it is done.
      await countAgentUsd($).catch(ignore)
      await countSpent($, result.usage).catch(ignore)
      return result
    }
    await followEffort($, e.effort).catch(ignore)
    const had = await heldFor($, e.messageCount)
    await expectReply($).catch(ignore)
    const sentAt = await $.clock.now()
    const result = yield* next(e)
    const ms = (await $.clock.now()) - sentAt
    countTokens(result.usage)
    await countSpent($, result.usage).catch(ignore)
    if (result.usage) await countRequest($, result.usage, had, e.messageCount)
    const tokens = result.usage?.output_tokens ?? 0
    if (tokens > 0 && ms > 0) {
      countTime(tokens, ms)
      const isLast = result.toolUses.length === 0
      await timeReply($, e.turnId, { answer: result.answer, isLast, tokens, ms }).catch(ignore)
    }
    return result
  })

  on('turn.complete', async ($, e, next) => {
    const result = await next(e)
    const sum = e.usage
    if (sum) {
      await updateActivity($, a => ({
        ...a,
        input: {
          fresh: a.input.fresh + sum.input_tokens,
          cacheRead: a.input.cacheRead + sum.cache_read_input_tokens,
          cacheWrite: a.input.cacheWrite + sum.cache_creation_input_tokens,
        },
      }))
    }
    if (e.agentId !== undefined) return result
    const u = await $.session.usage({ breakdown: 'summary' })
    // Before anything slow: the turn's end line may be drawing now.
    await endTurn($, e, u)
    const b = u.context.breakdown
    await updateActivity($, a => ({
      ...a,
      turns: a.turns + 1,
      model: b?.modelLabel ?? e.usage?.model ?? a.model,
      compactAt: b?.isAutoCompactEnabled ? b.autoCompactThreshold : undefined,
      window: b?.rawMaxTokens ?? a.window,
    }))
    await countAgents($).catch(ignore)
    await take($, u, 'quiet')
    await keepLastTurn($, e.durationMs, e.usage)
    void fetchAccount($).catch(ignore)
    void followRepo($).catch(ignore)
    void followPeers($).catch(ignore)
    await keepHistory($).catch(ignore)
    return result
  })

  // Count the main conversation's compactions: by the boundary row a compaction
  // writes, and by the PostCompact hook, in case a plugin answers one of them
  // before this one sees it. Both seen for one compaction count it once.
  on('session.append', { door: 'compaction' }, async ($, e, next) => {
    const result = await next(e)
    if (!e.agentId && e.message.type === 'system' && e.message.name === 'compact_boundary') await countCompaction($)
    return result
  }).catch(($, e, next) => next(e))
  on('classic.PostCompact', async ($, e, next) => {
    const result = await next(e)
    if (!e.agent_id) await countCompaction($)
    return result
  }).catch(($, e, next) => next(e))

  // Another login, or none: the limits kept are the last one's.
  on('command.run', { command: 'login' }, async ($, e, next) => {
    const result = await next(e)
    await forgetAccount($).catch(ignore)
    return result
  }).catch(($, e, next) => next(e))
  on('command.run', { command: 'logout' }, async ($, e, next) => {
    const result = await next(e)
    await forgetAccount($).catch(ignore)
    return result
  }).catch(($, e, next) => next(e))

  // /model and /config: show the new model at once, not at the next request.
  on('command.run', { command: 'model' }, async ($, e, next) => {
    const result = await next(e)
    await syncModel($).catch(ignore)
    return result
  }).catch(($, e, next) => next(e))
  on('config.set', async ($, e, next) => {
    const result = await next(e)
    if (e.key === 'model') await syncModel($).catch(ignore)
    return result
  }).catch(($, e, next) => next(e))
  on('command.run', { command: 'effort' }, async ($, e, next) => {
    const result = await next(e)
    await chooseEffort($, e.args).catch(ignore)
    return result
  }).catch(($, e, next) => next(e))

  answerCommands(on)
  draw(on)
}
