import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { defaultProfile, type Provider } from '../src/shared'
import { callHttp, validateEndpoint, listLocal } from '../src/providers/http'
const profile = (provider: Provider) => ({
  ...defaultProfile('a', provider),
  model: 'm',
  input: 1,
  output: 2,
  endpoint: provider === 'compatible' ? 'https://example.org/test' : '',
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
