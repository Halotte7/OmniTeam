import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { readAccount, readPrices, publicPrices, accountUrl } from '../src/providers/discovery'
import { type Transport } from '../src/providers/http'
import { available, defaultProfile, type Provider } from '../src/shared'
import { Store } from '../src/core/store'
import { closeDatabase, dispatch, initService, snapshot } from '../src/desktop/service'

const key = 'ephemeral-only-testing'
const model = {
  id: 'small',
  modalities: { input: ['text'], output: ['text'] },
  cost: { input: 0.023, output: 0.4 },
}
const listing = {
  id: 'small',
  architecture: { input_modalities: ['text'], output_modalities: ['text'] },
  pricing: { prompt: '0.00000015', completion: '0.0000006' },
}
test('public pricing requests never carry a key, body, user text or a private model identifier', async () => {
  for (const provider of ['openrouter', 'qwen'] as const) {
    const seen: unknown[] = []
    const res = await readPrices(provider, async (url, init) => {
      seen.push([url, init])
      return Response.json(
        provider === 'openrouter'
          ? { data: [listing] }
          : { 'alibaba-cn': { id: 'alibaba-cn', models: { small: model } } },
      )
    })
    assert.equal(seen.length, 1)
    const [url, init] = seen[0] as [string, RequestInit]
    assert.equal(
      url,
      provider === 'openrouter' ? 'https://openrouter.ai/api/v1/models' : 'https://models.dev/api.json',
    )
    assert.equal(init.credentials, 'omit')
    assert.equal(init.method, 'GET')
    assert.equal(init.headers, undefined)
    assert.equal(init.redirect, 'error')
    assert.equal(init.body, undefined)
    assert.deepEqual(
      res.offers.map((o) => [o.input, o.output]),
      provider === 'openrouter' ? [[0.15, 0.6]] : [[0.023, 0.4]],
    )
  }
  let calls = 0
  for (const p of ['codex', 'ollama', 'compatible', 'zcode', 'kimiCode', 'claudePlan'] as const) {
    await assert.rejects(
      readPrices(p, async () => {
        calls++
        throw Error('should not reach transport')
      }),
    )
  }
  assert.equal(calls, 0)
})
test('a mislabelled region, modality, deprecated or ambiguous price never becomes a usable offer', () => {
  assert.throws(() =>
    publicPrices('kimi', { moonshotai: { id: 'moonshotai', models: { small: model } } }),
  )
  const market = publicPrices('kimi', {
    'moonshotai-cn': {
      id: 'moonshotai-cn',
      models: {
        small: model,
        bad: model,
        old: { ...model, id: 'old', status: 'deprecated' },
        negative: { ...model, id: 'negative', cost: { input: -1, output: 1 } },
        missing: { ...model, id: 'missing', cost: { input: 1 } },
        video: { ...model, id: 'video', modalities: { input: ['text'], output: ['video'] } },
      },
    },
  })
  assert.deepEqual(
    market.offers.map((o) => o.id),
    ['small'],
  )
  assert.deepEqual(
    publicPrices('openrouter', {
      data: [
        listing,
        listing,
        { ...listing, id: 'vendor/a:free', pricing: { prompt: '0', completion: '0' } },
        { ...listing, id: 'paid', pricing: { ...listing.pricing, request: '0.01' } },
        { ...listing, id: 'broken', pricing: { prompt: '1e-7', completion: 'NaN' } },
        { ...listing, id: 'image/a' },
        { ...listing, id: '../../danger' },
        { ...listing, id: 'with spaces' },
      ],
    }).offers.map((m) => m.id),
    ['vendor/a:free'],
  )
})
test('read-only model listing is pinned to its vendor and never returns keys, server messages or non-text tools', async () => {
  const entries: Partial<Record<Provider, string>> = {
    openai: 'api.openai.com/v1/models',
    deepseek: 'api.deepseek.com/models',
    glm: 'open.bigmodel.cn/api/paas/v4/models',
    kimi: 'api.moonshot.cn/v1/models',
    minimax: 'api.minimax.cn/v1/models',
    qwen: 'dashscope.aliyuncs.com/compatible-mode/v1/models',
    claude: 'api.anthropic.com/v1/models?limit=100',
    claudeCode: 'api.anthropic.com/v1/models?limit=100',
    gemini: 'generativelanguage.googleapis.com/v1beta/models?pageSize=1000',
    compatible: 'company.example/v1/models',
  }
  for (const [p, domain] of Object.entries(entries)) {
    const provider = p as Provider
    const headers: Headers[] = []
    const targets: string[] = []
    const transport: Transport = async (url, init) => {
      headers.push(new Headers(init.headers))
      assert.equal(init.redirect, 'error')
      assert.equal(init.method, 'GET')
      assert.equal(init.cache, 'no-store')
      assert.equal(init.credentials, 'omit')
      assert.equal(init.body, undefined)
      targets.push(url)
      return Response.json({
        data: [
          { id: 'm', private: key },
          { id: 'ignore-' + key },
          { id: 'm' },
          { id: 'text-embedding-001' },
          { id: '<tag>' },
          { id: 'a/../b' },
          null,
        ],
        models: [
          { name: 'models/m', supportedGenerationMethods: ['generateContent'] },
          { name: 'models/skip', supportedGenerationMethods: ['embedContent'] },
        ],
      })
    }
    const ids = await readAccount(
      provider,
      p === 'compatible' ? 'https://company.example/v1/chat/completions' : '',
      key,
      transport,
    )
    assert.deepEqual(ids, ['m'])
    assert.deepEqual(targets, ['https://' + domain])
    assert.equal(
      headers[0].get('authorization'),
      p.startsWith('claude') || p === 'gemini' ? null : 'Bearer ' + key,
    )
    if (p === 'gemini') assert.equal(headers[0].get('x-goog-api-key'), key)
    if (p.startsWith('claude')) assert.equal(headers[0].get('x-api-key'), key)
  }
})
test('directory cursors stay on the original host, terminate safely and normalize Gemini IDs', async () => {
  const targets: string[] = []
  const models = await readAccount('gemini', '', key, async (url) => {
    targets.push(url)
    return Response.json({
      models: [
        { name: 'models/flash-' + targets.length, supportedGenerationMethods: ['generateContent'] },
      ],
      nextPageToken: 'https://private.example/cursor?p=1',
    })
  })
  assert.deepEqual(models, ['flash-1', 'flash-2'])
  assert.equal(targets.length, 2)
  assert.ok(targets.every((u) => new URL(u).hostname === 'generativelanguage.googleapis.com'))
  let page = 0
  const list = await readAccount('claude', '', key, async (url) => {
    if (page) assert.equal(new URL(url).searchParams.get('after_id'), String(page))
    return Response.json({ data: [{ id: 'demo-' + ++page }], has_more: true, last_id: String(page) })
  })
  assert.equal(list.length, 5)
})
test('model discovery rejects unauthorized targets, redirects, oversize, invalid or echoed secrets safely', async () => {
  for (const value of [
    'http://bad.test/chat/completions',
    'https://u:p@bad.test/chat/completions',
    'https://x.test/chat/completions?q=1',
    'https://x.test/chat/completions#kw',
    'https://x.test/no',
  ]) {
    assert.throws(() => accountUrl('compatible', value))
  }
  for (const p of ['codex', 'kimiCode', 'claudePlan', 'zcode', 'ollama', 'openrouter'] as const)
    assert.throws(() => accountUrl(p))
  assert.throws(() => accountUrl('openai', 'https://x.test/chat/completions'))
  for (const fake of [
    () => new Response(key, { status: 401 }),
    () => new Response(key, { status: 302 }),
    () => Response.json({ data: [{ id: key }] }),
    () => new Response('x'.repeat(2_000_001)),
    () => new Response('not json'),
    () => {
      throw Error('log ' + key)
    },
  ])
    await assert.rejects(
      readAccount('openai', '', key, async () => fake()),
      (e) => e instanceof Error && !e.message.includes(key),
    )
})
test('desktop IPC guards the encrypted vault and does not dispatch unpriced API models', async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'omniteam-discovery-'))
  const db = new Store(join(home, 'omniteam.db'))
  db.put('profiles', [])
  db.close()
  const requests: string[] = []
  initService({
    home,
    encrypt: async (s) => Buffer.from('wrapped ' + s),
    decrypt: async (b) => b.toString().slice(8),
    notify: () => {},
    display: () => false,
    open: async () => undefined,
    reveal: async () => '',
    failure: () => assert.fail(),
    finished: () => {},
    transport: async (url, opts) => {
      requests.push(url)
      assert.equal(new Headers(opts.headers).get('authorization'), 'Bearer ' + key)
      return Response.json({ data: [{ id: 'result' }] })
    },
  })
  t.after(() => {
    closeDatabase()
    rmSync(home, { recursive: true, force: true })
  })
  const p = { ...defaultProfile(crypto.randomUUID(), 'openai'), model: 'gpt-4o-mini' }
  const act = (op: string, value: unknown) => dispatch(false, op, value)
  assert.ok((await act('model', { profile: p, key })).ok)
  assert.equal(snapshot().profiles[0].input, 0.15)
  const existing = { provider: 'openai', source: p.id }
  assert.equal((await dispatch(true, 'accountModels', existing)).ok, false)
  assert.equal((await dispatch(true, 'prices', 'openai')).ok, false)
  assert.equal((await act('accountModels', { ...existing, provider: 'deepseek' })).ok, false)
  assert.equal(
    (
      await act('accountModels', {
        ...existing,
        provider: 'compatible',
        endpoint: 'https://example.org/v1/chat/completions',
      })
    ).ok,
    false,
  )
  assert.equal((await act('accountModels', { ...existing, other: true })).ok, false)
  const copy = { ...p, id: crypto.randomUUID(), model: 'unknown' }
  assert.equal((await act('model', { profile: { ...copy, provider: 'kimi' }, reuse: p.id })).ok, false)
  assert.equal(
    (await act('model', { profile: { ...copy, provider: 'claudeCode' }, reuse: p.id })).ok,
    false,
  )
  assert.equal(requests.length, 0)
  assert.ok((await act('model', { profile: copy, reuse: p.id })).ok)
  assert.equal(snapshot().profiles[1].input, null)
  assert.equal(available(snapshot().profiles[1], snapshot().status[copy.id]), false)
  assert.ok((await act('accountModels', existing)).ok)
  assert.ok((await act('remove', p.id)).ok)
  assert.equal((await act('accountModels', existing)).ok, false)
  assert.ok((await act('accountModels', { ...existing, source: copy.id })).ok)
  assert.ok(!JSON.stringify(snapshot()).includes(key))
  assert.equal(requests.length, 2)
  assert.equal(snapshot().history.length, 0)
})
