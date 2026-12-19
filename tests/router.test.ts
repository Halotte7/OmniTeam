import { test } from 'node:test'
import assert from 'node:assert/strict'
import { defaultProfile, defaults, type Profile } from '../src/shared'
import { callLog, choose, complexity, record, reservation, totals, overlapMs } from '../src/core/router'
test('measured parallel time counts a triple overlap once and ignores missing receipts', () => {
  const interval = (started: number, ended?: number) => ({
    started,
    ended,
    role: 'a',
    model: '',
    billing: 'local' as const,
  })
  assert.equal(
    overlapMs([
      interval(2, 7),
      interval(4, 6),
      interval(1, 10),
      interval(11, 15),
      interval(13, 17),
      interval(0),
    ]),
    7,
  )
  assert.equal(overlapMs([interval(0, 2), interval(2, 5), interval(9, 8)]), 0)
})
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
test('parallel receipts stay paired and lost or in-flight API receipts keep actual cost unknown', () => {
  const route = (n: number, billing: 'api' | 'subscription' | 'local' = 'api') => ({
    at: n,
    from: 'system',
    to: 'member' + n,
    kind: 'route' as const,
    text: '',
    route: {
      sequence: n,
      billing,
      model: 'M' + n,
      level: 1 as const,
      tier: 2 as const,
      retry: 0,
    },
  })
  const reply = (n: number) => ({
    at: 10 + n,
    from: 'member' + n,
    to: 'system',
    kind: 'usage' as const,
    text: 'result' + n,
    charge: {
      sequence: n,
      billing: 'api' as const,
      actualUsd: n,
      ok: true,
      ms: 10,
      input: 20,
      output: 5,
      modelId: 'm',
      reserved: 3,
    },
  })
  const partial = { events: [route(1), route(2), route(3, 'subscription'), route(4, 'local'), reply(2)] }
  const t = totals(partial)
  assert.equal(t.api, 2)
  assert.equal(t.subscription, 1)
  assert.equal(t.local, 1)
  assert.equal(t.spent, 2)
  assert.equal(t.unknown, 3)
  assert.equal(t.actual, undefined)
  const complete = { events: [...partial.events, reply(1)] }
  assert.equal(totals(complete).actual, 3)
  assert.deepEqual(
    callLog(complete).map((c) => [c.role, c.model, c.charge?.sequence]),
    [
      ['member1', 'result1', 1],
      ['member2', 'result2', 2],
      ['member3', 'M3', undefined],
      ['member4', 'M4', undefined],
    ],
  )
})
