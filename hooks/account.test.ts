import { expect, test } from 'claude-code/testing'

import { credentialsDir, parseAccount, tokenFrom, usesOwnBilling } from './account'
import { DEFAULTS, crossings, gauges, snapshot } from './format'

const NOW = Date.parse('2026-12-30T10:00:00Z')

// The shape the usage endpoint answered with, trimmed to what the gauge reads.
const BODY = JSON.stringify({
  five_hour: { utilization: 4 },
  limits: [
    { kind: 'session', group: 'session', percent: 4, percent_precise: 4.0, resets_at: '2026-12-30T12:20:00+00:00', scope: null },
    { kind: 'weekly_all', group: 'weekly', percent: 72, percent_precise: 72.0, resets_at: '2026-12-31T04:00:00+00:00', scope: null },
    {
      kind: 'weekly_scoped',
      group: 'weekly',
      percent: 90,
      percent_precise: 89.5,
      severity: 'critical',
      resets_at: '2026-12-31T04:00:00+00:00',
      scope: { model: { id: null, display_name: 'Fable' }, surface: null },
      scope_key: 'fable',
    },
  ],
})

test('reads the Fable weekly row and the windows', async () => {
  expect(parseAccount(BODY, NOW)).toEqual({
    at: NOW,
    models: [{ kind: 'model:fable', label: 'Fable', percent: 89.5, resetsAt: '2026-12-31T04:00:00+00:00' }],
    windows: [
      { kind: 'five_hour', percent: 4, resetsAt: '2026-12-30T12:20:00+00:00' },
      { kind: 'seven_day', percent: 72, resetsAt: '2026-12-31T04:00:00+00:00' },
    ],
  })
})

test('a subscription without model limits shows no model row', async () => {
  const a = parseAccount(JSON.stringify({ limits: [{ kind: 'session', percent: 10 }] }), NOW)
  expect(a?.models).toEqual([])
})

test('unknown answers yield nothing', async () => {
  expect(parseAccount('not json', NOW)).toBeNull()
  expect(parseAccount('{}', NOW)).toBeNull()
})

test('token from the stored credentials', async () => {
  expect(tokenFrom('{"claudeAiOauth":{"accessToken":"abc"}}')).toBe('abc')
  expect(tokenFrom('{}')).toBeUndefined()
  expect(tokenFrom('nope')).toBeUndefined()
})

test('Fable joins the gauges after the engine windows, and warns', async () => {
  const a = parseAccount(BODY, NOW)
  const s = snapshot(
    {
      context: { window: 400_000, percent: 10 },
      rateLimits: [{ kind: 'five_hour', percentUsed: 5, resetsAt: '2026-12-30T12:20:00Z' }],
    },
    NOW,
    NOW,
  )
  expect(gauges(s, DEFAULTS, a).map(g => `${g.label} ${g.percent} ${g.level}`)).toEqual([
    'ctx 10 ok',
    '5h 5 ok',
    'Fable 89.5 warn',
  ])
  expect(crossings(s, DEFAULTS, a).map(c => c.text)).toEqual(['Claude Fable weekly limit at 89.5%, resets in 18h'])
})

test('before the engine reports, the account windows stand in', async () => {
  const a = parseAccount(BODY, NOW)
  const s = snapshot({ context: { window: 400_000 }, rateLimits: [] }, NOW, NOW)
  expect(gauges(s, DEFAULTS, a).map(g => g.label)).toEqual(['5h', '7d', 'Fable'])
})

test('a session billed elsewhere does not show the stored login\'s limits', async () => {
  const none = { clouds: [undefined], keys: [undefined] }
  expect(usesOwnBilling(none, false)).toBe(false)
  expect(usesOwnBilling({ ...none, clouds: [undefined, '1'] }, true)).toBe(true)
  expect(usesOwnBilling({ ...none, clouds: ['0', 'false'] }, false)).toBe(false)
  expect(usesOwnBilling({ ...none, keys: [undefined, 'k'] }, false)).toBe(true)
  // A key set but not used: the session reports subscription limits.
  expect(usesOwnBilling({ ...none, keys: ['k'] }, true)).toBe(false)
})

test('the credentials folder: the custom one, else the home\'s', async () => {
  expect(credentialsDir('/work/claude', '/home/me')).toBe('/work/claude')
  expect(credentialsDir(undefined, 'C:\\Users\\me')).toBe('C:\\Users\\me/.claude')
  expect(credentialsDir(undefined, undefined)).toBeUndefined()
})
