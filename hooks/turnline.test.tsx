import { expect, test } from 'claude-code/testing'

const NOW = Date.parse('2026-12-30T04:00:00Z')

test("a turn's end line shows its cost and copies its answer", async ($, on) => {
  let usd = 1.2
  const copied: string[] = []
  const toasts: string[] = []
  on('clock.now', () => ({ value: NOW }))
  on('clock.after', () => ({ value: undefined }))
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

  on('session.measure', (_, e) => ({ changed: e.changed }))
  await $.session.measure({ context: { window: 400_000, tokens: 100_000, percent: 25 }, rateLimits: [], cost: { usd }, changed: ['cost'] })
  await $.prompt.submit({ text: 'hi', wait: false, origin: { kind: 'composer' } })
  usd = 1.62
  await $.turn.complete({ answer: 'the answer', durationMs: 8000, isAborted: false, turnId: 't1', reason: 'answer' })

  const ui = await $.ui.mount({
    plugin: 'usage-gauge',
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
    plugin: 'usage-gauge',
    surface: 'terminal',
    component: 'TurnDuration',
    props: { word: 'Baked', durationMs: 8000 },
    viewport: { columns: 120, rows: 40, isFullscreen: true },
  })
  await full.press({ key: 'copy:8000' })
  expect(copied).toEqual(['the answer'])
  expect(toasts).toContain("Copied this turn's answer")
  expect(JSON.stringify(await full.find({ type: 'Button' }))).toContain('✓ copied')
  await full.unmount()

  // A line for a turn it never saw is left as it was.
  const other = await $.ui.mount({
    plugin: 'usage-gauge',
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
  on('session.messages', () => ({
    value: [
      { role: 'user' as const, text: 'hi', toolUses: [] },
      { role: 'assistant' as const, text: 'fresh answer', toolUses: [] },
      { role: 'assistant' as const, text: '', toolUses: [] },
    ],
  }))
  await $.session.measure({ context: { window: 400_000, tokens: 100_000, percent: 25 }, rateLimits: [], cost: { usd: 2 }, changed: ['cost'] })
  await $.prompt.submit({ text: 'hi', wait: false, origin: { kind: 'composer' } })
  now = NOW + 12_000

  const ui = await $.ui.mount({
    plugin: 'usage-gauge',
    surface: 'terminal',
    component: 'TurnDuration',
    props: { word: 'Baked', durationMs: 11_800 },
  })
  const drawn = JSON.stringify(await ui.find({ type: 'Box' }))
  expect(drawn).toContain('$0.25')
  expect(drawn).toContain('success')
  await ui.unmount()
})
