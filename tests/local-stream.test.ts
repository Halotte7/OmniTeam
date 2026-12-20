import { test } from 'node:test'
import assert from 'node:assert/strict'
import { defaultProfile } from '../src/shared'
import { callHttp } from '../src/providers/http'
import { readLocalStream } from '../src/providers/local-stream'

function stream(rows: unknown[], split = false) {
  const raw = Buffer.from(rows.map((value) => JSON.stringify(value)).join('\r\n'))
  return new Response(
    new ReadableStream({
      start(c) {
        if (split) for (const byte of raw) c.enqueue(Uint8Array.of(byte))
        else c.enqueue(raw)
        c.close()
      },
    }),
    { headers: { 'Content-Type': 'application/x-ndjson; charset=utf-8' } },
  )
}
const frame = (content: string) => ({ done: false, message: { content } })
const terminal = {
  done: true,
  done_reason: 'stop',
  model: 'sample',
  prompt_eval_count: 101,
  eval_count: 41,
}
test('local JSON chunks decode across arbitrary UTF-8 boundaries, reporting bytes only and the final provider receipt', async () => {
  const bytes: number[] = []
  const reply = stream(
    [
      { done: false, message: { thinking: 'never show', content: '' } },
      frame('甲'),
      frame('乙12'),
      { ...terminal, message: { content: '。' } },
    ],
    true,
  )
  const p = { ...defaultProfile('local', 'ollama'), model: 'test' }
  const result = await callHttp(
    p,
    'synthetic',
    undefined,
    AbortSignal.timeout(1000),
    async (url, init) => {
      if (url.endsWith('/show')) return Response.json({ details: { family: 'local' } })
      assert.equal(JSON.parse(String(init.body)).stream, true)
      return reply
    },
    undefined,
    false,
    (n) => bytes.push(n),
  )
  assert.deepEqual(bytes, [3, 8])
  assert.equal(result.text, '甲乙12。')
  assert.equal(result.input, 101)
  assert.equal(result.output, 41)
  assert.equal(result.model, 'sample')
  assert.doesNotMatch(JSON.stringify(result), /never show/)
})
test('local stream refuses partial, malformed, failed, repeated terminal and truncated replies without quoting the raw error', async () => {
  for (const frames of [
    [frame('usable-looking text')],
    [frame('hi'), { error: 'do not include' }],
    [frame('hi'), terminal, terminal],
    [frame('hi'), { ...terminal, done_reason: 'length' }],
    [{ done: false, message: { content: 123 } }],
    [null],
  ])
    await assert.rejects(
      readLocalStream(stream(frames)),
      (err) => String(err).includes('本地模型') && !String(err).includes('do not include'),
    )
  await assert.rejects(readLocalStream(new Response('{malformed')), /格式/)
  await assert.rejects(readLocalStream(new Response(new Uint8Array(2_000_001))), /过大/)
})
test('runaway local output cancels upstream but allows repetitive text in actual file fields', async () => {
  let cancelled = false
  const repeated = '这是一个很长的重复片段'.repeat(85)
  const res = new Response(
    new ReadableStream({
      start(c) {
        c.enqueue(Buffer.from(JSON.stringify(frame(repeated)) + '\n'))
      },
      cancel() {
        cancelled = true
      },
    }),
  )
  await assert.rejects(readLocalStream(res), /连续重复/)
  assert.equal(cancelled, true)
  const json = JSON.stringify({ message: 'ready', files: [{ path: 'original.txt', content: repeated }] })
  const r = await readLocalStream(stream([frame(json.slice(0, -4)), frame(json.slice(-4)), terminal]))
  assert.equal(r.message.content, json)
})
