import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  exchangesFor,
  teamActivity,
  pendingCalls,
  openQuestions,
  handoffs,
  relatedMessage,
} from '../src/core/activity'
import { defaults, type Message, type Run } from '../src/shared'

const partial: Pick<Run, 'events' | 'jobs' | 'roles' | 'stage'> = {
  stage: 'working',
  roles: defaults,
  jobs: [
    { id: 'a', role: 'developer', state: 'running', level: 2, task: 'format figures', deps: [] },
    { id: 'b', role: 'developer', state: 'queued', level: 1, task: 'export', deps: ['a'] },
  ],
  events: [],
}
const route = (
  sequence: number,
  role: string,
  job: string,
  activity: 'work' | 'answer' = 'work',
): Message => ({
  at: sequence,
  from: 'system',
  to: role,
  job,
  kind: 'route',
  text: 'dispatch',
  route: { sequence, model: 'Qwen', billing: 'api', level: 2, tier: 2, retry: 0, activity },
})
test('one row per member handles a question, two simultaneous jobs, late receipt and multi-recipient filters', () => {
  const r = structuredClone(partial) as Run
  r.events.push(
    {
      at: 1,
      kind: 'message',
      text: 'Precision?',
      from: 'developer',
      to: 'analyst',
      job: 'a',
      exchange: 'question',
    },
    route(2, 'analyst', 'a', 'answer'),
  )
  assert.deepEqual(
    pendingCalls(r, 'a').map((c) => c.role),
    ['analyst'],
  )
  assert.equal(pendingCalls(r, '@developer').length, 0)
  const live = teamActivity(r)
  assert.equal(live.filter((m) => m.id === 'developer').length, 1)
  assert.equal(live.find((m) => m.id === 'developer')?.state, 'waiting')
  assert.equal(live.find((m) => m.id === 'analyst')?.operation, '答复问题')
  assert.match(live.find((m) => m.id === 'analyst')!.description, /Precision/)
  r.events.push(
    {
      at: 3,
      kind: 'message',
      from: 'analyst',
      to: 'developer',
      job: 'a',
      exchange: 'answer',
      text: '2',
    },
    route(3, 'developer', 'a'),
    route(4, 'developer', 'b'),
  )
  assert.equal(teamActivity(r).find((m) => m.id === 'developer')?.inFlight, 2)
  r.events.push(
    {
      at: 7,
      from: 'developer',
      to: 'system',
      kind: 'usage',
      text: 'Qwen',
      job: 'b',
      charge: {
        sequence: 4,
        input: 10,
        output: 15,
        modelId: '1',
        reserved: 0,
        ms: 3,
        billing: 'api',
        ok: true,
      },
    },
    {
      at: 8,
      from: 'developer',
      to: 'designer,analyst',
      kind: 'message',
      text: 'ready',
      job: 'b',
      exchange: 'handoff',
    },
  )
  const d = teamActivity(r).find((m) => m.id === 'developer')!
  assert.deepEqual(
    pendingCalls(r, '@developer').map((c) => c.job),
    ['a'],
  )
  assert.equal(pendingCalls(r, 'b').length, 0)
  assert.equal(d.inFlight, 1)
  assert.equal(d.tokens, 25)
  assert.equal(d.partial, true)
  assert.equal(d.since, 3)
  assert.equal(exchangesFor(r, 'analyst').length, 3)
  assert.equal(exchangesFor(r, 'designer')[0].e.text, 'ready')
  assert.equal(exchangesFor(r, 'design').length, 0)
})
test('a missing receipt from an earlier attempt is never shown as a running model', () => {
  const r = structuredClone(partial) as Run
  const old = route(1, 'developer', 'a')
  old.route!.lost = true
  r.events.push(old)
  assert.ok(teamActivity(r).every((m) => m.inFlight === 0))
  r.events.push({
    at: 2,
    kind: 'status',
    from: 'system',
    to: 'developer',
    text: 'limit',
    waitUntil: 1234,
  })
  assert.equal(teamActivity(r, 3).find((m) => m.id === 'developer')?.state, 'delayed')
  assert.equal(teamActivity(r, 1235).find((m) => m.id === 'developer')?.state, 'queued')
  assert.equal(teamActivity(r, 3).find((m) => m.id === 'developer')?.retryAt, 1234)
  assert.equal(pendingCalls(r).length, 0)
  r.stage = 'interrupted'
  r.events.push(route(3, 'designer', 'a', 'answer'))
  assert.ok(teamActivity(r).every((m) => m.inFlight === 0))
})

test('nested consultation and handoff are attributed to real recipients even across a parked interval', () => {
  const r = structuredClone(partial) as Run
  r.jobs[1].role = 'designer'
  const message = (
    from: string,
    to: string,
    exchange: Message['exchange'],
    sourceCall: number,
    replyTo?: number,
  ): Message => ({
    from,
    to,
    exchange,
    kind: 'message',
    job: 'a',
    at: sourceCall,
    text: 'Q' + sourceCall,
    sourceCall,
    replyTo,
  })
  const ask = message('developer', 'analyst', 'question', 1)
  const check = message('analyst', 'researcher', 'question', 2, 1)
  r.events.push(ask, check)
  const status = (id: string) => teamActivity(r).find((m) => m.id === id)!
  assert.equal(status('developer').operation, '等待 Analyst')
  assert.equal(status('analyst').operation, '等待 Researcher')
  assert.equal(status('researcher').state, 'queued')
  assert.equal(openQuestions(r).length, 2)
  assert.equal(relatedMessage(r, check)?.index, 0)
  r.stage = 'shelved'
  assert.equal(status('analyst').state, 'saved')
  r.stage = 'working'
  r.events.push(message('researcher', 'analyst', 'answer', 3, 2))
  assert.deepEqual(openQuestions(r), [ask])
  assert.equal(status('developer').operation, '等待 Analyst')
  assert.match(status('analyst').description, /答复 Developer/)
  const response = message('analyst', 'developer', 'answer', 4, 1)
  r.events.push(response)
  assert.equal(openQuestions(r).length, 0)
  assert.equal(relatedMessage(r, response)?.index, 0)
  assert.equal(handoffs(r, 'b').length, 0)
  const e = message('developer', 'researcher,designer', 'handoff', 5, 4)
  r.events.push(e)
  assert.deepEqual(handoffs(r, 'b'), [{ e, index: 4 }])
  assert.equal(handoffs(r, 'a').length, 5)
  assert.equal(handoffs(r, 'none').length, 0)
})
