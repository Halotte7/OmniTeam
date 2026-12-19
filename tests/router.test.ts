import { test } from 'node:test'
import assert from 'node:assert/strict'
import { defaultProfile, defaults, type Profile } from '../src/shared'
import { choose, complexity, record, reservation, totals } from '../src/core/router'
const small = defaultProfile('small', 'ollama'),
  big = defaultProfile('big'),
  paid = defaultProfile('pay', 'openai')
small.tier = 1
big.tier = 3
paid.input = 1
paid.output = 4
const pick = (profiles: Profile[], level: 1 | 2 | 3 = 1, free = 1, stats = {}, role = defaults[3]) =>
  choose(profiles, stats, role, level, 'hello', free, new Set())?.p.id
test('difficulty, price, skills and pins route without matching model names', () => {
  assert.equal(complexity('hello'), 1)
  assert.equal(complexity('设计并发架构'), 3)
  assert.equal(pick([big, small]), 'small')
  assert.equal(pick([small, big], 3), 'big')
  assert.equal(pick([small, paid], 2, 0), 'small')
  assert.equal(pick([paid], 2, 0), undefined)
  assert.equal(pick([small, big], 1, 1, {}, { ...defaults[3], pin: 'big' }), 'big')
  assert.equal(pick([{ ...small, skills: ['plan'] }]), undefined)
  assert.equal(pick([{ ...paid, input: null }]), undefined)
})
test('latency, cooldown, recovery and quota reservation', () => {
  const slow = record(undefined, true, 100000),
    bad = record(record(undefined, false, 1000), false, 1200)
  assert.equal(pick([small, { ...small, id: 'b' }], 1, 1, { small: slow }), 'b')
  assert.equal(pick([small, big], 1, 1, { small: bad }), 'big')
  assert.equal(pick([small, big], 1, 1, { small: record(bad, true, 10) }), 'small')
  assert.equal(reservation(big, '你好'), 0)
  assert.ok(reservation(paid, '你好') > 0.016)
})
test('missing usage never becomes a reported zero, subscriptions never become API cost', () => {
  const charge = { ms: 1, modelId: 'm', ok: true, reserved: 0.1, billing: 'api' as const }
  const e = { at: 0, from: 'm', to: 's', kind: 'usage' as const, text: '', charge }
  const r = totals({
    events: [e, { ...e, charge: { ...charge, billing: 'subscription', input: 12, output: 2 } }],
  })
  assert.equal(r.subscription, 1)
  assert.equal(r.spent, 0.1)
  assert.equal(r.actual, undefined)
  assert.equal(r.unknown, 1)
})
