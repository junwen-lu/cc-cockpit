import { expect, test } from 'claude-code/testing'

import { addRequest, lostTokens, NO_SPEND, readRate, whyOf } from './why'

const C = { costWarn: 0.5, costCritical: 2 }
const usage = (read: number, written: number, output = 100, model = 'claude-opus-5-6') => ({
  model,
  input_tokens: 0,
  output_tokens: output,
  cache_creation_input_tokens: written,
  cache_read_input_tokens: read,
  ephemeral_1h_input_tokens: written,
})

test('the price of a cache read, by model', async () => {
  expect(['claude-opus-5-6', 'claude-sonnet-5-5', 'us.anthropic.claude-opus-5-5-v1:0'].map(readRate)).toEqual([0.05, 0.05, 0.05])
  expect(['claude-fable-5-2', 'claude-fable-5'].map(readRate)).toEqual([0.025, 0.1])
  expect(['claude-opus-5', 'claude-opus-4-8', 'claude-haiku-5-5', 'claude-sonnet-4-20250514', 'other'].map(readRate)).toEqual([0.1, 0.1, 0.1, 0.1, 0.1])
})

test('what the cache lost: not a shorter conversation, nor its last few tokens', async () => {
  expect(lostTokens(usage(20_000, 185_000), 200_000)).toBe(180_000)
  expect(lostTokens(usage(195_000, 10_000), 200_000)).toBe(0)
  expect(lostTokens(usage(20_000, 10_000), 200_000)).toBe(0) // compacted or cleared
  expect(lostTokens(usage(20_000, 25_000), 0)).toBe(0) // the first request
})

test('a turn is explained by its largest part', async () => {
  const cold = addRequest(NO_SPEND, usage(20_000, 185_000), 180_000, ['ttl_expired_1h'])
  expect(whyOf(1.5, 0, cold, C)).toEqual({ kind: 'cache', cause: 'expired', tokens: 180_000 })
  expect(whyOf(1.5, 0, addRequest(NO_SPEND, usage(20_000, 185_000), 180_000, ['model_changed']), C)).toMatchObject({ cause: 'model' })
  expect(whyOf(1.5, 0, addRequest(NO_SPEND, usage(20_000, 185_000), 180_000), C)).toMatchObject({ cause: 'lost' })
  expect(whyOf(3, 2.1, cold, C)).toEqual({ kind: 'agents', percent: 70 })
  // One the person can act on goes before a larger one they cannot.
  expect(whyOf(3, 1.3, addRequest(NO_SPEND, usage(20_000, 250_000), 0), C)).toEqual({ kind: 'agents', percent: 43 })
  let long = NO_SPEND
  for (let i = 0; i < 40; i++) long = addRequest(long, usage(300_000, 1000, 300), 0)
  expect(whyOf(2.7, 0, long, C)).toEqual({ kind: 'context', requests: 40, tokens: 300_000 })
  expect(whyOf(2.1, 0, addRequest(NO_SPEND, usage(20_000, 250_000), 0), C)).toEqual({ kind: 'input', tokens: 250_000 })
  expect(whyOf(2.1, 0, addRequest(NO_SPEND, usage(20_000, 1000, 100_000), 0), C)).toEqual({ kind: 'output' })
})

test('a cheap turn, a merely long one and an even mix go unexplained', async () => {
  const cold = addRequest(NO_SPEND, usage(20_000, 185_000), 180_000, ['ttl_expired_1h'])
  expect(whyOf(0.4, 0, cold, C)).toBeUndefined()
  expect(whyOf(1, 0, addRequest(NO_SPEND, usage(20_000, 100_000), 0), C)).toBeUndefined()
  expect(whyOf(3, 1, { ...NO_SPEND, input: 1, output: 1, context: 1, requests: 1 }, C)).toBeUndefined()
  expect(whyOf(0, 0, NO_SPEND, C)).toBeUndefined()
})
