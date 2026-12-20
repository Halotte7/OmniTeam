import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { defaultProfile, type Provider } from '../src/shared'
import { RetryLater, ConnectionBlocked } from '../src/core/router'
import { providers } from '../src/providers'
import { callHttp, validateEndpoint, listLocal, retryMs } from '../src/providers/http'
const profile = (provider: Provider) => ({
  ...defaultProfile('a', provider),
  model: 'm',
  input: 1,
  output: 2,
  endpoint: provider === 'compatible' ? 'https://example.org/test' : '',
})
test('Retry-After supports seconds and HTTP dates, avoids replay after auth failure or extended throttling', async () => {
  const now = Date.UTC(2025, 1, 1)
  assert.equal(retryMs(new Date(now + 7000).toUTCString(), now), 7000)
  assert.equal(retryMs('12'), 12000)
  assert.equal(retryMs(null), 2000)
  const request = (status: number, retry: string) =>
    callHttp(
      profile('deepseek'),
      'goal',
      'fixture',
      AbortSignal.timeout(500),
      async () => new Response('do not log', { status, headers: { 'Retry-After': retry } }),
    )
  await assert.rejects(
    request(429, '8'),
    (e: unknown) => e instanceof RetryLater && e.waitMs === 8000 && !e.message.includes('do not log'),
  )
  await assert.rejects(request(503, '120'), ConnectionBlocked)
  for (const status of [401, 403, 404]) await assert.rejects(request(status, '5'), ConnectionBlocked)
})
const cases: Partial<Record<Provider, any>> = {
  openai: {
    output: [{ type: 'message', content: [{ type: 'output_text', text: 'ok' }] }],
    usage: { input_tokens: 7, output_tokens: 3 },
  },
  claude: {
    content: [{ type: 'text', text: 'ok' }],
    usage: { input_tokens: 5, cache_read_input_tokens: 2, output_tokens: 3 },
  },
  gemini: {
    candidates: [{ content: { parts: [{ text: 'ok' }] } }],
    usageMetadata: { promptTokenCount: 7, candidatesTokenCount: 2, thoughtsTokenCount: 1 },
  },
  ollama: { message: { content: 'ok' }, prompt_eval_count: 7, eval_count: 3 },
}
for (const provider of ['deepseek', 'glm', 'kimi', 'minimax', 'qwen', 'compatible'] as Provider[])
  cases[provider] = {
    choices: [{ message: { content: 'ok' } }],
    usage: { prompt_tokens: 7, completion_tokens: 3, actual_cost_usd: 0.001 },
  }
for (const [id, value] of Object.entries(cases))
  test('HTTP contract / ' + id, async (t) => {
    const p = profile(id as Provider)
    const server = createServer(async (req, res) => {
      let data = ''
      for await (const chunk of req) data += chunk
      if (req.url === '/api/show') {
        assert.equal(id, 'ollama')
        assert.equal(JSON.parse(data).model, 'm')
        return res.end(JSON.stringify({ details: { family: 'qwen2' } }))
      }
      assert.ok(data.includes('hello'))
      const key = req.headers.authorization ?? req.headers['x-goog-api-key'] ?? req.headers['x-api-key']
      if (id === 'ollama') assert.equal(key, undefined)
      else assert.ok(key?.includes('test-key'))
      res.end(JSON.stringify(value))
    })
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
    t.after(() => {
      server.closeAllConnections()
      server.close()
    })
    const port = (server.address() as any).port
    const r = await callHttp(p, 'hello', 'test-key', AbortSignal.timeout(2000), async (url, init) => {
      assert.ok(!url.includes('test-key'))
      assert.equal(init.redirect, 'error')
      return fetch('http://127.0.0.1:' + port + new URL(url).pathname, init)
    })
    assert.deepEqual([r.text, r.input, r.output], ['ok', 7, 3])
    assert.equal(r.actualUsd, id === 'compatible' ? 0.001 : undefined)
  })
test('endpoint policy and error bodies do not leak keys', async () => {
  const p = profile('compatible')
  for (const endpoint of ['http://example.com', 'https://a:b@x', 'https://x/?token=1'])
    assert.throws(() => validateEndpoint({ ...p, endpoint }))
  await assert.rejects(
    callHttp(
      p,
      'hi',
      'sensitive',
      new AbortController().signal,
      async () => new Response('sensitive', { status: 401 }),
    ),
    (e) => String(e).includes('401') && !String(e).includes('sensitive'),
  )
})

test('local provider never forwards prompts or keys to cloud-tagged or remote Ollama models', async () => {
  const p = profile('ollama')
  for (const model of ['foo:cloud', 'foo:latest-cloud', 'foo-cloud', 'foo@cloud'])
    assert.throws(() => validateEndpoint({ ...p, model }))
  const tags = await listLocal(async () =>
    Response.json({
      models: [
        { name: 'abc:1' },
        { name: 'abc:cloud' },
        { name: 'alias', remote_host: 'https://example.com' },
        { name: 'hi', remote_model: 'abc' },
      ],
    }),
  )
  assert.deepEqual(tags, ['abc:1'])
  for (const meta of [{ remote_host: 'https://x.invalid' }, { remote_model: 'other' }, {}]) {
    let calls = 0
    await assert.rejects(
      callHttp(p, 'secret goal', 'secret key', AbortSignal.timeout(500), async (url, init) => {
        calls++
        assert.equal(url, 'http://127.0.0.1:11434/api/show')
        assert.ok(!JSON.stringify(init).includes('secret'))
        return Response.json(meta)
      }),
      /本地/,
    )
    assert.equal(calls, 1)
  }
})

test('Ollama port selection stays on loopback for discovery, preflight and inference', async () => {
  const p = { ...profile('ollama'), localPort: 48126 }
  for (const port of [0, 80, 65536, 11434.5, NaN])
    assert.throws(() => validateEndpoint({ ...p, localPort: port }))
  const seen: string[] = []
  const transport = async (url: string) => {
    seen.push(url)
    if (url.endsWith('/tags')) return Response.json({ models: [{ name: 'm' }] })
    if (url.endsWith('/show')) return Response.json({ details: { family: 'test' } })
    return Response.json({ message: { content: 'ok' } })
  }
  assert.deepEqual(await listLocal(transport, p.localPort), ['m'])
  assert.equal((await callHttp(p, 'hello', undefined, AbortSignal.timeout(1000), transport)).text, 'ok')
  assert.deepEqual(
    seen,
    ['tags', 'show', 'chat'].map((m) => 'http://127.0.0.1:48126/api/' + m),
  )
})

test(
  'long HTTP calls stop while waiting for headers or body, with no redirect or fallback',
  { timeout: 25000 },
  async (t) => {
    let requests = 0
    let mode = ''
    let waiting = Promise.withResolvers<void>()
    const server = createServer(async (req, res) => {
      for await (const _ of req) {
        /* drain */
      }
      if (req.url === '/api/show') return res.end(JSON.stringify({ details: { family: 'local' } }))
      requests++
      assert.equal(req.url, '/api/chat')
      if (mode === 'redirect') return res.writeHead(307, { Location: '/never' }).end()
      if (mode === 'ready') return res.end(JSON.stringify({ message: { content: 'ok' } }))
      if (mode === 'body') res.writeHead(200, { 'Content-Type': 'application/json' }).write('{')
      waiting.resolve()
    })
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
    t.after(() => {
      server.closeAllConnections()
      server.close()
    })
    const address = server.address()
    assert.ok(address && typeof address !== 'string')
    const model = { ...profile('ollama'), localPort: address.port }
    const invoke = providers(
      async () => assert.fail('no key for local'),
      async () => assert.fail('no gateway for local'),
    )
    for (const phase of ['headers', 'body']) {
      mode = phase
      waiting = Promise.withResolvers<void>()
      const ctrl = new AbortController()
      const running = invoke(model, 'test', ctrl.signal, undefined, phase === 'headers' ? 10 : 20)
      await Promise.race([
        waiting.promise,
        running.then(() => assert.fail('Expected a pending request')),
      ])
      await new Promise((resolve) => setTimeout(resolve, 40))
      ctrl.abort()
      await assert.rejects(running, /已取消/)
    }
    mode = 'redirect'
    await assert.rejects(invoke(model, 'test', new AbortController().signal, undefined, 10))
    mode = 'ready'
    assert.equal((await invoke(model, 'test', new AbortController().signal, undefined, 20)).text, 'ok')
    assert.equal(requests, 4)
  },
)

test('extended deadlines keep an explicit API transport and its abort signal', async () => {
  let called = 0
  const invoke = providers(
    async () => 'test-key',
    async (url, init) => {
      called++
      assert.match(url, /deepseek/)
      assert.equal(init.redirect, 'error')
      assert.equal(init.signal?.aborted, false)
      return Response.json({ choices: [{ message: { content: 'ready' } }] })
    },
  )
  assert.equal(
    (await invoke(profile('deepseek'), 'test', new AbortController().signal, undefined, 10)).text,
    'ready',
  )
  assert.equal(called, 1)
})

test('Ollama advisory replies have a shorter generation budget and CPU thread selection stays local', async () => {
  const p = { ...profile('ollama'), localThreads: 4 }
  const seen: Record<string, number>[] = []
  const transport = async (url: string, init: RequestInit) => {
    if (url.endsWith('/show')) return Response.json({ details: { family: 'test' } })
    const body = JSON.parse(String(init.body))
    seen.push(body.options)
    return Response.json({ message: { content: 'ok' } })
  }
  for (const brief of [true, false])
    await callHttp(p, 'hello', undefined, AbortSignal.timeout(1000), transport, {}, brief)
  assert.equal(seen[0].num_thread, 4)
  assert.equal(seen[0].num_predict, 768)
  assert.equal(seen[1].num_predict, 4096)
  assert.equal(seen[1].repeat_penalty, 1.08)
})
