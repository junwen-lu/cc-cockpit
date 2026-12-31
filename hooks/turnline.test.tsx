import type { On } from 'claude-code'
import { expect, test, type Engine } from 'claude-code/testing'

const NOW = Date.parse('2026-12-30T04:00:00Z')

test("a turn's end line shows its cost and copies its answer", async ($, on) => {
  let usd = 1.2
  const copied: string[] = []
  const toasts: string[] = []
  // Timers wait until the test lets them run.
  let runTimers = () => {}
  const held = new Promise<void>(done => (runTimers = done))
  on('clock.now', () => ({ value: NOW }))
  on('clock.after', async () => {
    await held
    return { value: undefined }
  })
  on('session.usage', () => ({
    value: { context: { window: 400_000, tokens: 100_000, percent: 25 }, rateLimits: [], cost: { usd }, startedAt: NOW },
  }))
  on('ui.copy', (_, e) => {
    copied.push(e.text)
    return { value: { isCopied: true } }
  })
  on('ui.toast', (_, e) => {
    toasts.push(e.text)
    return { value: undefined }
  })
  on('turn.complete', () => ({ text: '' }))
  on('prompt.submit', (_, e) => ({ text: e.text }))
  on('turn.start', (_, e) => ({ turnId: e.turnId }))

  on('session.measure', (_, e) => ({ changed: e.changed }))
  await $.session.measure({ context: { window: 400_000, tokens: 100_000, percent: 25 }, rateLimits: [], cost: { usd }, changed: ['cost'] })
  await $.prompt.submit({ text: 'hi', wait: false, origin: { kind: 'composer' } })
  await $.turn.start({ text: 'hi', turnId: 't1' })
  usd = 1.62
  await $.turn.complete({ answer: 'the answer', durationMs: 8000, isAborted: false, turnId: 't1', reason: 'answer' })

  const ui = await $.ui.mount({
    plugin: 'cc-cockpit',
    surface: 'terminal',
    component: 'TurnDuration',
    props: { word: 'Baked', durationMs: 8000 },
  })
  const drawn = JSON.stringify(await ui.find({ type: 'Box' }))
  expect(drawn).toContain('cost: ')
  expect(drawn).toContain('$0.42')
  expect(drawn).toContain('/copy')
  expect(await ui.find({ type: 'Button' })).toBeUndefined()
  await ui.unmount()

  // In the fullscreen terminal the icon is a button that copies the answer.
  const full = await $.ui.mount({
    plugin: 'cc-cockpit',
    surface: 'terminal',
    component: 'TurnDuration',
    requestId: 'line-1',
    props: { word: 'Baked', durationMs: 8000 },
    viewport: { columns: 120, rows: 40, isFullscreen: true },
  })
  const button = async () => JSON.stringify(await full.find({ type: 'Button' }))
  expect(await button()).toContain('⧉ copy')
  await full.press({ key: 'copy:line-1' })
  expect(copied).toEqual(['the answer'])
  // The line says it was copied, with no toast, and a moment later offers to copy again.
  expect(toasts).toEqual([])
  expect(await button()).toContain('✓ copied')
  expect(await button()).toContain('success')
  runTimers()
  for (let i = 0; i < 50 && !(await button()).includes('⧉ copy'); i++) await Promise.resolve()
  expect(await button()).toContain('⧉ copy')
  await full.unmount()

  // A line for a turn it never saw is left as it was.
  const other = await $.ui.mount({
    plugin: 'cc-cockpit',
    surface: 'terminal',
    component: 'TurnDuration',
    props: { word: 'Baked', durationMs: 60_000 },
  })
  expect(await other.find({ type: 'Button' })).toBeUndefined()
  await other.unmount()
})

test('an end line drawn before the turn is recorded reads the turn afresh', async ($, on) => {
  let now = NOW
  on('clock.now', () => ({ value: now }))
  on('session.usage', () => ({
    value: { context: { window: 400_000, tokens: 100_000, percent: 25 }, rateLimits: [], cost: { usd: now === NOW ? 2 : 2.25 }, startedAt: NOW },
  }))
  on('session.measure', (_, e) => ({ changed: e.changed }))
  on('prompt.submit', (_, e) => ({ text: e.text }))
  on('turn.start', (_, e) => ({ turnId: e.turnId }))
  on('session.messages', () => ({
    value: [
      { role: 'user' as const, text: 'hi', toolUses: [] },
      { role: 'assistant' as const, text: 'fresh answer', toolUses: [] },
      { role: 'assistant' as const, text: '', toolUses: [] },
    ],
  }))
  await $.session.measure({ context: { window: 400_000, tokens: 100_000, percent: 25 }, rateLimits: [], cost: { usd: 2 }, changed: ['cost'] })
  await $.prompt.submit({ text: 'hi', wait: false, origin: { kind: 'composer' } })
  await $.turn.start({ text: 'hi', turnId: 't1' })
  now = NOW + 12_000

  const ui = await $.ui.mount({
    plugin: 'cc-cockpit',
    surface: 'terminal',
    component: 'TurnDuration',
    props: { word: 'Baked', durationMs: 11_800 },
  })
  const drawn = JSON.stringify(await ui.find({ type: 'Box' }))
  expect(drawn).toContain('$0.25')
  expect(drawn).toContain('success')
  await ui.unmount()
})

for (const ultracode of [false, true]) test(`the model line shows the main thread's effort, not a subagent's${ultracode ? ', or UltraCode' : ''}`, async ($, on) => {
  on('settings.read', () => ({ value: ultracode ? { ultracode: true } : {} }) as never)
  on('clock.now', () => ({ value: NOW }))
  on('clock.after', () => ({ value: undefined }))
  on('session.usage', () => ({
    value: {
      context: { window: 400_000, tokens: 100_000, percent: 25, breakdown: { modelLabel: 'Opus 5.5', rawMaxTokens: 400_000, isAutoCompactEnabled: false } },
      rateLimits: [],
      startedAt: NOW,
    } as never,
  }))
  on('session.measure', (_, e) => ({ changed: e.changed }))
  on('turn.complete', () => ({ text: '' }))
  on('turn.step', async function* (_, e) {
    return { turnId: e.turnId, index: e.index, answer: '', toolUses: [], stopReason: 'end_turn', usage: null } as never
  })
  const step = async (effort: 'high' | 'low', agentId?: string) => {
    const it = $.turn.step({ turnId: 't1', index: 0, model: 'claude-opus-5-5', effort, messageCount: 1, agentId } as never)
    for await (const _ of it as AsyncIterable<unknown>) void _
  }
  await step('high')
  await step('low', 'a1')
  await $.turn.complete({ answer: '', durationMs: 1000, isAborted: false, turnId: 't1', reason: 'answer' })

  const ui = await $.ui.mount({
    plugin: 'cc-cockpit',
    surface: 'terminal',
    component: 'PromptHint',
    props: { isDraft: false, isWorking: false, hint: '' },
  })
  const drawn = JSON.stringify(await ui.find({ type: 'Box' }))
  expect(drawn).toContain('Opus 5.5')
  expect(drawn).toContain(ultracode ? ' (UltraCode)' : ' (High)')
  expect(drawn).not.toContain(ultracode ? ' (High)' : 'UltraCode')
  expect(drawn).not.toContain('Low')
  await ui.unmount()
})

test('a switch of model or effort shows at once, before any request', async ($, on) => {
  let id = 'claude-opus-5-5'
  let label = 'Opus 5.5'
  let pin: string | undefined
  const settings: Record<string, unknown> = { effortLevel: 'high', modelSettings: { 'claude-opus-5-5': { effortLevel: 'xhigh' } } }
  on('clock.now', () => ({ value: NOW }))
  on('clock.after', () => ({ value: undefined }))
  on('session.model', () => ({ value: id }))
  on('env.get', (_, e) => ({ value: e.name === 'CLAUDE_CODE_EFFORT_LEVEL' ? pin : undefined }) as never)
  on('settings.read', () => ({ value: settings }) as never)
  on('session.usage', () => ({
    value: {
      context: { window: 400_000, tokens: 100_000, percent: 25, breakdown: { modelLabel: label, rawMaxTokens: 400_000, isAutoCompactEnabled: false } },
      rateLimits: [],
      startedAt: NOW,
    } as never,
  }))
  on('session.measure', (_, e) => ({ changed: e.changed }))
  on('command.run', () => ({ text: '' }))
  on('config.set', (_, e) => ({ value: e.value }) as never)
  const run = (command: string, args = '') =>
    $.command.run({ command, args, origin: { kind: 'composer' }, presentation: { isFullscreen: false, columns: 120 } })
  const drawn = async () => {
    const ui = await $.ui.mount({ plugin: 'cc-cockpit', surface: 'terminal', component: 'PromptHint', props: { isDraft: false, isWorking: false, hint: '' } })
    const text = JSON.stringify(await ui.find({ type: 'Box' }))
    await ui.unmount()
    return text
  }

  await $.session.measure({ context: { window: 400_000, tokens: 100_000, percent: 25 }, rateLimits: [], changed: ['context'] })
  await run('model', 'opus')
  expect(await drawn()).toContain('Opus 5.5 (XHigh)')
  await run('effort', 'low')
  expect(await drawn()).toContain('Opus 5.5 (Low)')

  // /model: nothing saved for the new model, so no effort is guessed (the
  // top-level effortLevel is not what it runs at).
  id = 'claude-sonnet-5-5'
  label = 'Sonnet 5.5'
  await run('model', 'sonnet')
  const switched = await drawn()
  expect(switched).toContain('Sonnet 5.5')
  expect(switched).not.toContain('(High)')
  expect(switched).not.toContain('(Low)')

  // The picker: what it saved for the model.
  settings.modelSettings = { 'claude-sonnet-5-5': { effortLevel: 'medium' } }
  await run('effort')
  expect(await drawn()).toContain('Sonnet 5.5 (Medium)')

  // The environment's pin wins over what /effort names.
  pin = 'max'
  await run('effort', 'low')
  expect(await drawn()).toContain('Sonnet 5.5 (Max)')
})

test("a turn's end line shows its output speed: tokens over request time, tools and subagents left out", async ($, on) => {
  let now = NOW
  let usage = { input_tokens: 0, cache_creation_input_tokens: 0, cache_read_input_tokens: 0, output_tokens: 0 }
  let took = 0
  on('clock.now', () => ({ value: now }))
  on('clock.after', () => ({ value: undefined }))
  on('session.usage', () => ({
    value: { context: { window: 400_000, tokens: 100_000, percent: 25 }, rateLimits: [], cost: { usd: 1 }, startedAt: NOW },
  }))
  on('session.messages', () => ({ value: [{ role: 'assistant' as const, text: 'an answer', toolUses: [] }] }))
  on('session.measure', (_, e) => ({ changed: e.changed }))
  on('prompt.submit', (_, e) => ({ text: e.text }))
  on('turn.start', (_, e) => ({ turnId: e.turnId }))
  on('turn.complete', () => ({ text: '' }))
  on('turn.step', async function* (_, e) {
    now += took
    return { turnId: e.turnId, index: e.index, answer: '', toolUses: [], stopReason: 'end_turn', usage } as never
  })
  const step = async (turnId: string, tokens: number, ms: number, agentId?: string) => {
    usage = { input_tokens: 10, cache_creation_input_tokens: 1000, cache_read_input_tokens: 200_000, output_tokens: tokens }
    took = ms
    const it = $.turn.step({ turnId, index: 0, model: 'claude-opus-5-6', messageCount: 1, agentId } as never)
    for await (const _ of it as AsyncIterable<unknown>) void _
  }
  const prompt = async (turnId: string) => {
    await $.prompt.submit({ text: 'hi', wait: false, origin: { kind: 'composer' } })
    await $.turn.start({ text: 'hi', turnId })
  }
  const done = (turnId: string, durationMs: number) =>
    $.turn.complete({ answer: 'an answer', durationMs, isAborted: false, turnId, reason: 'answer' })
  const line = async (durationMs: number) => {
    const ui = await $.ui.mount({ plugin: 'cc-cockpit', surface: 'terminal', component: 'TurnDuration', props: { word: 'Baked', durationMs } })
    const text = JSON.stringify(await ui.find({ type: 'Box' }))
    await ui.unmount()
    return text
  }

  await prompt('t1')
  await step('t1', 100, 2000)
  now += 60_000 // a tool runs
  await step('t1', 700, 6000)
  await step('a', 5000, 1000, 'a1')
  // Drawn before the turn is recorded, then after.
  expect(await line(now - NOW)).toContain('100 tok/s')
  await done('t1', 69_000)
  const full = await line(69_000)
  expect(full).toContain('avg 100 tok/s')
  // New input and output, the subagent's too; what the cache held is left out.
  expect(full).toContain('↑in 3.0k ↓out 5.8k')

  // Too few tokens to judge by: its own speed, in grey; the line before keeps its own.
  now += 60_000
  const at = now
  await prompt('t2')
  expect(await line(now - at)).not.toContain('tok/s')
  await step('t2', 4, 1500)
  await done('t2', 1500)
  const short = await line(1500)
  expect(short).toContain('/copy')
  expect(short).toContain('3 tok/s')
  expect(short).not.toContain('error')
  expect(short).toContain('↑in 1.0k ↓out 4')
  expect(short).not.toContain('avg') // one request is no average
  expect(await line(69_000)).toContain('100 tok/s')
})

/** Runs requests and draws replies, on a clock of the test's own. */
function replyKit($: Engine, on: On) {
  let now = NOW
  let during: (() => Promise<unknown>) | undefined
  let reply = { answer: '', tokens: 0, ms: 0 }
  const turn = { id: 't1', callsTool: true }
  on('clock.now', () => ({ value: now }))
  on('clock.after', () => ({ value: undefined }))
  on('turn.step', async function* (_, e) {
    now += reply.ms
    await during?.()
    return { turnId: e.turnId, index: e.index, answer: reply.answer, toolUses: turn.callsTool ? [{ id: 'u', name: 'Bash', input: {} }] : [], stopReason: 'end_turn', usage: { output_tokens: reply.tokens } } as never
  })
  const step = async (answer: string, tokens: number, ms: number, draw?: () => Promise<unknown>, agentId?: string) => {
    reply = { answer, tokens, ms }
    during = draw
    const it = $.turn.step({ turnId: turn.id, index: 0, model: 'claude-opus-5-6', messageCount: 1, agentId } as never)
    for await (const _ of it as AsyncIterable<unknown>) void _
    now += 1000
  }
  const draw = async (requestId: string, text: string) => {
    const ui = await $.ui.mount({ plugin: 'cc-cockpit', surface: 'terminal', component: 'AssistantMessage', requestId, props: { text, isFirstOfReply: true } } as never)
    const box = await ui.find({ type: 'Box' })
    await ui.unmount()
    return box ? JSON.stringify(box) : ''
  }
  return { turn, step, draw, pass: (ms: number) => void (now += ms) }
}

test('each reply shows the speed of the request that wrote it', async ($, on) => {
  const { turn, step, draw } = replyKit($, on)
  // Drawn before its request ends, as in a session.
  await step('First, the date.', 200, 2000, () => draw('m1', 'First, the date.'))
  await step('ok', 4, 1500, () => draw('m2', 'ok'))
  // Drawn after it; the turn's last reply, not its only one.
  turn.callsTool = false
  await step('Done.\n', 300, 10_000)
  const m3 = await draw('m3', 'Done.')
  expect(m3).toContain('30 tok/s')
  expect(m3).toContain('warning')
  await step('', 50, 1000) // a request that only calls a tool
  expect(await draw('m3', 'Done.')).toContain('30 tok/s')

  const m1 = await draw('m1', 'First, the date.')
  expect(m1).toContain('100 tok/s')
  expect(m1).toContain('success')
  const m2 = await draw('m2', 'ok')
  expect(m2).toContain('3 tok/s')
  expect(m2).toContain('dimColor')
})

test("a turn's only reply leaves its speed to the end line", async ($, on) => {
  const { turn, step, draw } = replyKit($, on)
  turn.id = 't2'
  turn.callsTool = false
  await step('Hello.', 300, 3000, () => draw('m5', 'Hello.'))
  expect(await draw('m5', 'Hello.')).not.toContain('tok/s')
  turn.id = 't3'
  turn.callsTool = true
  await step('', 50, 1000)
  turn.callsTool = false
  await step('Hi.', 300, 3000)
  expect(await draw('m6', 'Hi.')).not.toContain('tok/s')
})

test("an earlier message with the same text, or a subagent's, takes no speed", async ($, on) => {
  const { step, draw, pass } = replyKit($, on)
  await draw('old', 'ok')
  pass(1000)
  await step('ok', 4, 1500)
  expect(await draw('old', 'ok')).not.toContain('tok/s')
  expect(await draw('new', 'ok')).toContain('3 tok/s')
  await step('Agent text', 500, 1000, undefined, 'a1')
  expect(await draw('m4', 'Agent text')).not.toContain('tok/s')
})

/** Main-loop turns with their end lines: each turn costs $1 a request and writes `tokens`. */
function turnKit($: Engine, on: On) {
  let now = NOW
  let usd = 0
  let tokens = 0
  let input = { read: 0, written: 0 }
  const copied: string[] = []
  on('clock.now', () => ({ value: now }))
  on('clock.after', () => ({ value: undefined }))
  on('session.usage', () => ({
    value: {
      context: { window: 400_000, tokens: 100_000, percent: 25 },
      rateLimits: [],
      cost: { usd },
      promptCache: { isWarm: true, ttl: '1h' as const, lastMissCauses: ['ttl_expired_1h' as const] },
      startedAt: NOW,
    },
  }))
  on('agent.list', () => ({ value: (kit.agent === undefined ? [] : [{ id: 'a1', status: 'running', cost: { usd: kit.agent } }]) as never }))
  on('session.messages', () => ({ value: [{ role: 'assistant' as const, text: 'latest answer', toolUses: [] }] }))
  on('session.measure', (_, e) => ({ changed: e.changed }))
  on('prompt.submit', (_, e) => ({ text: e.text }))
  on('turn.start', (_, e) => ({ turnId: e.turnId }))
  on('turn.complete', () => ({ text: '' }))
  on('ui.toast', () => ({ value: undefined }))
  on('ui.copy', (_, e) => {
    copied.push(e.text)
    return { value: { isCopied: true } }
  })
  on('turn.step', async function* (_, e) {
    now += 1000
    usd += 1
    const usage = { model: e.model, input_tokens: 0, cache_creation_input_tokens: input.written, cache_read_input_tokens: input.read, output_tokens: tokens }
    return { turnId: e.turnId, index: e.index, answer: '', toolUses: [], stopReason: 'end_turn', usage } as never
  })
  const submit = (turnId?: string) => $.prompt.submit({ text: 'hi', wait: false, origin: { kind: 'composer' }, turnId })
  const start = (turnId: string) => $.turn.start({ text: 'hi', turnId })
  const step = async (turnId: string, n: number, sent = { read: 0, written: 0 }, agentId?: string) => {
    tokens = n
    input = sent
    for await (const _ of $.turn.step({ turnId, index: 0, model: 'claude-opus-5-6', messageCount: 1, agentId } as never) as AsyncIterable<unknown>) void _
    // What the session measures after each response.
    await $.session.measure({ context: { window: 400_000, tokens: 100_000, percent: 25 }, rateLimits: [], cost: { usd }, changed: ['cost'] })
  }
  const complete = (turnId: string, durationMs: number, answer = turnId) =>
    $.turn.complete({ answer, durationMs, isAborted: false, turnId, reason: 'answer' })
  const line = async (requestId: string, durationMs: number, copies = false, columns = 120) => {
    const ui = await $.ui.mount({
      plugin: 'cc-cockpit',
      surface: 'terminal',
      component: 'TurnDuration',
      requestId,
      props: { word: 'Baked', durationMs },
      viewport: { columns, rows: 40, isFullscreen: true },
    } as never)
    const text = JSON.stringify((await ui.find({ type: 'Box' })) ?? '')
    if (copies) await ui.press({ key: `copy:${requestId}` })
    await ui.unmount()
    return text
  }
  const kit = { submit, start, step, complete, line, copied, pass: (ms: number) => void (now += ms), agent: undefined as number | undefined }
  return kit
}

test('a prompt typed during a turn does not restart its count', async ($, on) => {
  const { submit, start, step, complete, line } = turnKit($, on)
  await submit()
  await start('t1')
  await step('t1', 700)
  await submit('t1') // typed while t1 runs
  await step('t1', 200)
  await complete('t1', 2000)
  const drawn = await line('l1', 2000)
  expect(drawn).toContain('$2.00')
  expect(drawn).toContain('↓out 900')
})

test('a turn that starts without a prompt counts from its own start', async ($, on) => {
  const { submit, start, step, complete, line } = turnKit($, on)
  await submit()
  await start('t1')
  await step('t1', 700)
  await complete('t1', 1000)
  await start('t2')
  await step('t2', 200)
  await complete('t2', 1300)
  const drawn = await line('l2', 1300)
  expect(drawn).toContain('$1.00')
  expect(drawn).toContain('↓out 200')
})

test("an end line never takes another turn's figures or answer", async ($, on) => {
  const { start, step, complete, line, copied, pass } = turnKit($, on)
  // Two turns of the very same length, their lines drawn as in a session: before the turn is recorded.
  await start('t1')
  await step('t1', 300)
  expect(await line('l1', 1000)).toContain('↓out 300')
  await complete('t1', 1000)
  pass(60_000)
  await start('t2')
  await step('t2', 400)
  expect(await line('l2', 1000)).toContain('↓out 400')
  await complete('t2', 1000)
  expect(await line('l1', 1000, true)).toContain('↓out 300')
  expect(await line('l2', 1000, true)).toContain('↓out 400')
  expect(copied).toEqual(['t1', 't2'])
  // A line of a turn it did not see, nearly as long.
  expect(await line('old', 1200)).not.toContain('↓out')
})

test('end lines keep their figures over a long session', async ($, on) => {
  const { start, step, complete, line } = turnKit($, on)
  for (let i = 0; i < 60; i++) {
    await start(`t${i}`)
    await step(`t${i}`, 100 + i)
    await complete(`t${i}`, 1000 + i)
  }
  expect(await line('l0', 1000)).toContain('↓out 100')
  expect(await line('l59', 1059)).toContain('↓out 159')
})

test('the end line says why a turn cost much, when it fits', async ($, on) => {
  const kit = turnKit($, on)
  await kit.start('t1')
  await kit.step('t1', 100, { read: 0, written: 200_000 })
  await kit.complete('t1', 1000)
  // New input at $1 is no news; from the red threshold it would be.
  expect(await kit.line('l1', 1000)).not.toContain('new input')
  await kit.start('t2')
  await kit.step('t2', 100, { read: 20_000, written: 185_000 })
  await kit.complete('t2', 1100)
  expect(await kit.line('l2', 1100)).toContain('$1.00 (cache expired, 180k cached again)')
  const narrow = await kit.line('l2', 1100, false, 60)
  expect(narrow).toContain('$1.00')
  expect(narrow).not.toContain('cache expired')
})

test("the line under a background subagent's result covers all since its turn began", async ($, on) => {
  const kit = turnKit($, on)
  await kit.start('t1') // launches the subagent
  await kit.step('t1', 100)
  await kit.complete('t1', 1000)
  kit.agent = 1
  await kit.step('a', 5000, undefined, 'a1') // $1 more, after t1 has ended
  kit.agent = undefined // done, and gone from the list
  kit.pass(10_000)
  await kit.start('t2') // its result
  await kit.step('t2', 50)
  // Drawn just before the turn is recorded: 13 s since t1 began, though t2 took one.
  const drawn = await kit.line('l2', 13_000)
  await kit.complete('t2', 1000)
  for (const text of [drawn, await kit.line('l2', 13_000)]) {
    expect(text).toContain('$3.00')
    expect(text).toContain('avg 75 tok/s')
    expect(text).toContain('↓out 5.2k')
  }
  // The next turn is its own again.
  await kit.start('t3')
  await kit.step('t3', 70)
  expect(await kit.line('l3', 1000)).toContain('↓out 70')
})

test('subagents show as the reason when most of the cost is theirs', async ($, on) => {
  const kit = turnKit($, on)
  await kit.start('t1')
  await kit.step('t1', 100)
  kit.agent = 1
  await kit.step('a', 5000, undefined, 'a1')
  kit.agent = 2
  await kit.step('a', 5000, undefined, 'a1')
  await kit.complete('t1', 3000)
  expect(await kit.line('l1', 3000)).toContain('$3.00 (subagents 67%)')
})
