import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  catalog,
  differentRates,
  findModels,
  matchPrice,
  pricedFields,
  usdFromCny,
  type Market,
} from '../src/core/catalog'
import {
  available,
  defaultProfile,
  profileSchema,
  services,
  defaults,
  type Provider,
} from '../src/shared'
import { choose, estimate, reservation } from '../src/core/router'
import { validateEndpoint } from '../src/providers/http'
import { family } from '../src/core/team'

function connection(provider: Provider, model: string) {
  return {
    ...defaultProfile(crypto.randomUUID(), provider),
    model,
    ...pricedFields(matchPrice(provider, model)),
  }
}
test('an old profile can be compared without changing its saved rates, and band order is enforced', () => {
  const legacy = { ...connection('openai', 'gpt-4o-mini'), input: 35, output: 9, pricing: undefined }
  assert.equal(differentRates(legacy), true)
  assert.equal(legacy.input, 35)
  const o = connection('openai', 'gpt-4o-mini')
  assert.equal(differentRates(o), false)
  const b = { from: 50000, input: 1, output: 2 }
  for (const bands of [
    [b, b],
    [b, { ...b, from: 40000 }],
  ]) {
    const altered = { ...o, pricing: { ...o.pricing, bands } }
    assert.equal(profileSchema.safeParse(altered).success, false)
  }
  assert.equal(differentRates(connection('codex', '')), false)
})
test('model search handles Chinese provider names, punctuation, exact matches and account isolation', () => {
  const search = (query: string) => findModels('openai', query, [], undefined, true)
  for (const [word, provider] of [
    ['智谱清言', 'glm'],
    ['通义千问', 'qwen'],
    ['Deep Seek', 'deepseek'],
    ['Anthropic', 'claude'],
    ['谷歌', 'gemini'],
  ]) {
    assert.ok(search(word).length)
    assert.ok(search(word).every((i) => i.provider === provider))
  }
  assert.equal(search('GPT4Omini')[0].id, 'gpt-4o-mini')
  assert.equal(search('undefined').length, 0)
  assert.deepEqual(findModels('openai', 'deepseek'), [])
  const account = findModels('openai', '', ['deepseek-private', 'gpt-4o-mini', 'gpt-4o-mini'])
  assert.deepEqual(account[0], {
    provider: 'openai',
    id: 'deepseek-private',
    account: true,
    offer: undefined,
  })
  assert.equal(account.filter((i) => i.id === 'gpt-4o-mini').length, 1)
  assert.ok(account[1].account)
  assert.equal(account[1].offer?.input, 0.15)
  assert.equal(findModels('compatible', 'gpt-4o-mini', [], undefined, true).length, 0)
  assert.equal(matchPrice('openai', 'GPT4Omini'), undefined)
})
test('all bundled rates yield complete, routable profiles with a source and deterministic band order', () => {
  let count = 0
  for (const provider of Object.keys(services) as Provider[]) {
    const entries = catalog(provider)
    const priced = services[provider][1] === 'api' && !['compatible', 'openrouter'].includes(provider)
    assert.equal(entries.length > 0, priced, provider)
    assert.equal(new Set(entries.map((x) => x.id)).size, entries.length)
    for (const item of entries) {
      count++
      const p = profileSchema.parse(connection(provider, item.id))
      assert.ok(p.pricing?.asOf)
      validateEndpoint(p)
      let last = 0
      for (const b of p.pricing?.bands ?? []) {
        assert.ok(b.from > last)
        last = b.from
      }
      assert.ok(Number.isFinite(reservation(p, 'task')))
    }
  }
  assert.ok(count > 60)
})
test('matching requires provider and exact ID; lookalikes, custom gateways and plans cannot borrow prices', () => {
  assert.equal(matchPrice('openai', ' gpt-4o-mini ')?.input, 0.15)
  assert.equal(matchPrice('openai', 'gpt-4o-mini-private'), undefined)
  const alt: Market = {
    provider: 'openai',
    offers: [{ id: 'test', input: 2, output: 3, pricing: { asOf: '2026-12-21', source: 'models.dev' } }],
  }
  assert.ok(matchPrice('openai', 'test', alt))
  for (const provider of [
    'codex',
    'claudePlan',
    'ollama',
    'kimiCode',
    'zcode',
    'compatible',
    'deepseek',
  ] as const) {
    assert.equal(matchPrice(provider, 'gpt-4o-mini'), undefined)
    assert.equal(matchPrice(provider, 'test', alt), undefined)
  }
  assert.equal(matchPrice('claudePlan', 'claude-sonnet-4-6'), undefined)
  assert.equal(matchPrice('claudeCode', 'claude-sonnet-4-6')?.input, 3)
  assert.equal(family('openrouter'), undefined)
  assert.equal(
    matchPrice('deepseek', 'deepseek-flash', {
      provider: 'deepseek',
      offers: [{ ...alt.offers[0], id: 'deepseek-flash', input: 0.15 }],
    })?.input,
    0.3,
  )
})
test('USD conversion, tier boundaries and reservations use exact per-million units', () => {
  const q = connection('qwen', 'qwen3.7-flash')
  assert.equal(q.input, usdFromCny(0.2))
  assert.equal(estimate(q, { input: 32000, output: 0 }), (32000 * usdFromCny(0.2)) / 1e6)
  assert.equal(
    estimate(q, { input: 32001, output: 100 }),
    (32001 * usdFromCny(0.6) + 100 * usdFromCny(2.4)) / 1e6,
  )
  assert.equal(
    estimate(q, { input: 256001, output: 10 }),
    (256001 * usdFromCny(1.2) + 10 * usdFromCny(4.8)) / 1e6,
  )
  const p = connection('claude', 'claude-haiku-5-5')
  assert.equal(estimate(p, { input: 100000, output: 0 }), 0.01)
  assert.equal(estimate(p, { input: 100001, output: 0 }), 0.0500005)
  assert.equal(reservation(p, '字'.repeat(34000)), (103024 * 0.5 + 4096 * 2.5) / 1e6)
})
test('unknown prices can be saved pending, never used as free API calls', () => {
  const p = connection('openai', 'untested-model')
  assert.doesNotThrow(() => validateEndpoint(p, true))
  assert.throws(() => validateEndpoint(p))
  assert.throws(() => validateEndpoint({ ...p, input: 0, output: 0 }, true))
  assert.throws(() => validateEndpoint({ ...p, input: 3 }, true))
  assert.equal(available(p, '密钥已加密'), false)
  assert.equal(reservation(p, ''), Infinity)
  const known = connection('glm', 'glm-4.7-flash')
  assert.equal(reservation(known, ''), 0)
  assert.equal(choose([known], {}, defaults[0], 1, '', 0, new Set()), undefined)
  assert.ok(choose([known], {}, defaults[0], 1, '', 0.01, new Set()))
})
