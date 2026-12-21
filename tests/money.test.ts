import { test } from 'node:test'
import assert from 'node:assert/strict'
import { moneyText, moneyValue } from '../src/core/money'
import { defaultProfile, profileSchema } from '../src/shared'
import { estimate, reservation } from '../src/core/router'

test('fractional API prices and budgets round-trip, including Chinese input and pastes', () => {
  for (const raw of ['0.035', '.035', ' ００．０３５ ', '0。035', '00.03500']) {
    assert.equal(moneyValue(raw, 'rate'), 0.035)
    assert.equal(moneyValue(raw, 'budget'), 0.035)
  }
  for (const n of [1, 1e-12, 3.27e-7, 0.00000004, 0.03, 0.27, 1.005, 689.25, 100000]) {
    assert.ok(!moneyText(n).includes('e'))
    assert.equal(moneyValue(moneyText(n), 'rate'), n)
  }
  assert.equal(moneyText(null), '')
  assert.equal(moneyValue('0', 'budget'), 0)
  assert.equal(moneyValue('0.00', 'budget'), 0)
  assert.equal(moneyValue('0.00', 'rate'), undefined)
  assert.equal(moneyValue('10000.0001', 'budget'), undefined)
  assert.equal(moneyValue('100000.1', 'rate'), undefined)
})
test('unfinished or ambiguous input never becomes an approved amount', () => {
  for (const raw of [
    '',
    '-',
    ' ',
    '.',
    '0.',
    '5.',
    '1e-2',
    '1,234',
    '0.2xx',
    'NaN',
    'Infinity',
    '0x1',
    '-2',
    '1.1.1',
    '13\n6',
    '0.000000000000000011111111111111111111111111111',
  ]) {
    assert.equal(moneyValue(raw, 'rate'), undefined, raw)
    assert.equal(moneyValue(raw, 'budget'), undefined, raw)
  }
})
test('sub-dollar rates reach persisted profile, estimates and reservations without rounding to whole dollars', () => {
  const profile = profileSchema.parse({
    ...defaultProfile(crypto.randomUUID(), 'deepseek'),
    model: 'deepseek-flash',
    input: moneyValue('0.035', 'rate'),
    output: moneyValue('.29', 'rate'),
  })
  assert.equal(estimate(profile, { input: 1_000_000, output: 0 }), 0.035)
  assert.equal(estimate(profile, { input: 0, output: 1_000_000 }), 0.29)
  assert.equal(reservation(profile, ''), (1024 * 0.035 + 4096 * 0.29) / 1e6)
  for (const p of ['codex', 'claudePlan', 'ollama'] as const) {
    const free = { ...profile, provider: p }
    assert.equal(estimate(free, { input: 1_000_000, output: 1_000_000 }), undefined)
    assert.equal(reservation(free, 'test'), 0)
  }
})
