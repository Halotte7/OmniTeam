import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { mkdtempSync, rmSync, realpathSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { defaultProfile, defaults, previousModels, requestSchema, type RequestSpec } from '../src/shared'
import { approve, Engine, previewShared, type Setup } from '../src/core/engine'
import { Store } from '../src/core/store'
import { checkDelivery, textRule } from '../src/core/acceptance'
import { draftShape } from '../src/core/shapes'
import { validatePlan } from '../src/core/protocol'
import { totals, ConnectionBlocked, RetryLater } from '../src/core/router'
const plan = {
  strategy: 'split',
  jobs: [
    { id: 'a', role: 'developer', task: 'alpha', deps: [], level: 1 },
    { id: 'b', role: 'analyst', task: 'beta', deps: [], level: 1 },
  ],
}
const output = (content = 'ok', path = 'hello.md') => ({
  message: 'My report: ' + content,
  files: [{ path, content }],
})
const review = { approved: true, feedback: 'audited', delivery: 'ready', memory: 'm' }
function setup(t: TestContext, responses: unknown[], options: Partial<RequestSpec> = {}): Setup {
  const dir = () => realpathSync.native(mkdtempSync(join(tmpdir(), 'omni-engine-')))
  const root = dir(),
    base = dir()
  t.after(() => {
    for (const d of [root, base]) rmSync(d, { recursive: true, force: true, maxRetries: 3 })
  })
  return {
    project: { id: 'p', root, name: 'test', memory: 'fact' },
    roles: defaults,
    base,
    git: false,
    stats: {},
    save: () => {},
    spec: {
      goal: 'test',
      selected: [],
      folder: '',
      allowFiles: true,
      mode: 'guided',
      useMemory: true,
      calls: 14,
      budget: 0,
      parallel: 2,
      ...options,
    },
    profiles: [defaultProfile('a')],
    invoke: async (p, text, signal) => {
      const r = responses.shift()
      assert.ok(r, 'Unexpected model call')
      if (typeof r === 'function')
        return { text: JSON.stringify(await r(text, signal, p.id)), input: 30, output: 20 }
      return { text: JSON.stringify(r), input: 30, output: 20 }
    },
  }
}
test('the dispatch context must match the preview even if only one input changes', (t) => {
  const opt = setup(t, [], { selected: ['chosen.md'] })
  const file = join(opt.project.root, 'chosen.md')
  writeFileSync(file, 'first')
  writeFileSync(join(opt.project.root, 'unselected.md'), 'never included')
  const preview = previewShared(opt.project, opt.spec)
  assert.deepEqual(preview.files, [{ path: 'chosen.md', content: 'first' }])
  assert.equal(preview.memory, 'fact')
  opt.expectedContext = preview.digest
  assert.doesNotThrow(() => new Engine(opt))
  for (const change of [
    { goal: 'different' },
    { selected: [] },
    { useMemory: false },
    { reference: { runId: 'x', text: 'unconfirmed' } },
  ])
    assert.throws(() => new Engine({ ...opt, spec: { ...opt.spec, ...change } }), /共享内容已变化/)
  assert.throws(() => new Engine({ ...opt, project: { ...opt.project, id: 'other' } }), /共享内容已变化/)
  assert.throws(
    () => new Engine({ ...opt, project: { ...opt.project, memory: 'updated' } }),
    /共享内容已变化/,
  )
  writeFileSync(file, 'second')
  assert.throws(() => new Engine(opt), /共享内容已变化/)
  assert.deepEqual(readdirSync(opt.base), [])
  assert.equal(previewShared(opt.project, { ...opt.spec, useMemory: false }).memory, '')
})
test('files changed after launch cannot change context in later calls', async (t) => {
  const inspect = (response: unknown) => (prompt: string) => {
    assert.match(prompt, /"content":"confirmed"/)
    assert.doesNotMatch(prompt, /changed-after-confirmation/)
    return response
  }
  const opt = setup(
    t,
    [inspect({ ...plan, jobs: [plan.jobs[0]] }), inspect(output()), inspect(review)],
    { selected: ['chosen.md'] },
  )
  const file = join(opt.project.root, 'chosen.md')
  writeFileSync(file, 'confirmed')
  const engine = new Engine({ ...opt, expectedContext: previewShared(opt.project, opt.spec).digest })
  writeFileSync(file, 'changed-after-confirmation')
  const task = await engine.start()
  assert.equal(task.stage, 'approval', task.error)
  assert.equal(task.calls, 3)
  assert.equal(readFileSync(file, 'utf8'), 'changed-after-confirmation')
})
test('a blocked CLI is not retried or used by later team members', async (t) => {
  const denied = () => {
    throw new ConnectionBlocked('permission required')
  }
  const one = setup(t, [denied])
  const failed = await new Engine(one).start()
  assert.equal(failed.calls, 1)
  assert.equal(failed.error, 'permission required')
  assert.equal(failed.reserved, 0)
  const alternatives = setup(t, [denied, plan, output(), output(), review])
  alternatives.profiles.push({ ...defaultProfile('b', 'ollama'), tier: 3 })
  const switched = await new Engine(alternatives).start()
  assert.equal(switched.stage, 'approval')
  assert.deepEqual(
    switched.events.filter((e) => e.charge).map((e) => e.charge?.modelId),
    ['a', 'b', 'b', 'b', 'b'],
  )
})
test('a task can restrict the role pool without removing planning or cross-review', async (t) => {
  const opt = setup(
    t,
    [
      (prompt: string) => {
        assert.match(prompt, /Choose from developer\./)
        assert.ok(!prompt.includes('"id":"designer"'))
        return { ...plan, jobs: [plan.jobs[0]] }
      },
      output(),
      review,
    ],
    { workers: ['developer'] },
  )
  const r = await new Engine(opt).start()
  assert.equal(r.stage, 'approval')
  assert.deepEqual(
    r.roles.map((x) => x.id),
    ['leader', 'developer', 'reviewer'],
  )
  for (const ids of [['unknown'], ['reviewer'], ['leader'], ['developer', 'developer']])
    assert.throws(() => new Engine({ ...opt, spec: { ...opt.spec, workers: ids } }), /角色不可用/)
})
test('follow-up shares only the explicit delivery excerpt with every participant', async (t) => {
  const inspect = (answer: unknown) => (prompt: string) => {
    assert.match(prompt, /"previousDelivery":"prior answer"/)
    assert.match(prompt, /"projectMemory":""/)
    assert.match(prompt, /"sharedFiles":\[\]/)
    return answer
  }
  const opt = setup(
    t,
    [inspect({ ...plan, jobs: [plan.jobs[0]] }), inspect(output()), inspect(review)],
    { reference: { runId: randomUUID(), text: 'prior answer' }, useMemory: false },
  )
  assert.equal((await new Engine(opt).start()).stage, 'approval')
  opt.spec.reference!.text = 'password=AAAAAAAAAAAAAAAAAAAA'
  assert.throws(() => new Engine(opt), /敏感/)
})
test('dependencies must be a finite DAG with active roles', () => {
  for (const deps of [['a'], ['missing']])
    assert.throws(() => validatePlan({ ...plan, jobs: [{ ...plan.jobs[0], deps }] }, defaults, 2))
  assert.throws(() => validatePlan(plan, [], 3))
  assert.throws(() => validatePlan(plan, defaults, 1))
  assert.doesNotThrow(() => validatePlan(plan, defaults, 2))
})
test('two workers overlap, conflict is negotiated, no writes until approved', async (t) => {
  let concurrent = 0,
    peak = 0
  const send = async (text: string) => {
    peak = Math.max(++concurrent, peak)
    await delay(10)
    concurrent--
    return output(text.includes('Developer') ? 'A' : 'B')
  }
  const opt = setup(t, [
    plan,
    send,
    send,
    { message: 'take both' },
    (s: string) => {
      assert.ok(s.includes('take both'))
      return output('merged')
    },
    (s: string) => {
      assert.ok(s.includes('merged'))
      return review
    },
  ])
  const r = await new Engine(opt).start()
  assert.equal(peak, 2)
  assert.ok(r.jobs.every((j) => j.started && j.ended && j.ended >= j.started))
  assert.deepEqual(
    r.events.filter((e) => e.route).map((e) => e.route!.sequence),
    [1, 2, 3, 4, 5, 6],
  )
  assert.deepEqual(
    r.events
      .filter((e) => e.charge)
      .map((e) => e.charge!.sequence)
      .sort(),
    [1, 2, 3, 4, 5, 6],
  )
  assert.equal(r.stage, 'approval')
  assert.equal(r.calls, 6)
  assert.deepEqual(readdirSync(opt.project.root), [])
  approve(r, opt.project, true)
  assert.equal(r.delivery?.source, 'approval')
  assert.ok(r.delivery?.at && r.delivery.at <= r.ended!)
  assert.equal(readFileSync(join(opt.project.root, 'hello.md'), 'utf8'), 'merged')
  assert.throws(() => approve(r, opt.project, true))
})
test('peer question and dependent job include actual replies, then cross-review rejects and revises', async (t) => {
  const opt = setup(
    t,
    [
      { ...plan, jobs: [plan.jobs[0], { ...plan.jobs[1], deps: ['a'] }] },
      { ...output(), ask: { to: 'designer', question: 'color?' } },
      (s: string) => {
        assert.match(s, /color\?/)
        return { message: 'indigo' }
      },
      (s: string) => {
        assert.match(s, /indigo/)
        return output('indigo')
      },
      (s: string) => {
        assert.match(s, /My report: indigo/)
        return { message: 'report', files: [] }
      },
      { ...review, approved: false, feedback: 'fix color' },
      (s: string) => {
        assert.match(s, /fix color/)
        return output('blue')
      },
      review,
    ],
    { mode: 'auto' },
  )
  const r = await new Engine(opt).start()
  assert.equal(r.stage, 'done', r.error)
  assert.equal(r.revision, 1)
  assert.deepEqual(
    r.events.filter((e) => e.exchange).map((e) => [e.exchange, e.sourceCall]),
    [
      ['strategy', 1],
      ['assignment', 1],
      ['assignment', 1],
      ['question', 2],
      ['answer', 3],
      ['handoff', 4],
      ['handoff', 5],
      ['feedback', 6],
      ['revision', 7],
      ['approval', 8],
    ],
  )
  assert.deepEqual(
    r.events.flatMap((e) => e.route?.activity ?? []),
    ['plan', 'work', 'answer', 'clarify', 'work', 'review', 'revise', 'review'],
  )
  assert.equal(r.delivery?.source, 'auto')
  assert.equal(readFileSync(join(opt.project.root, 'hello.md'), 'utf8'), 'blue')
})
const one = { ...plan, jobs: plan.jobs.slice(0, 1) }
test('independent review keeps retry, clarification and revision outside the reserved operator', async (t) => {
  const opt = setup(
    t,
    [
      one,
      { ...output(), ask: { to: 'reviewer', question: 'write for me?' } },
      output(),
      { ...review, approved: false },
      output('improved'),
      review,
    ],
    { independentReview: true, timeoutMinutes: 10 },
  )
  opt.profiles.push(defaultProfile('local', 'ollama'))
  const invoke = opt.invoke
  opt.invoke = async (...args) => {
    assert.equal(args[4], 10)
    return invoke(...args)
  }
  const r = await new Engine(opt).start()
  assert.equal(r.stage, 'approval', r.error)
  assert.equal(r.reviewerFamily, 'OpenAI')
  assert.deepEqual(
    r.events.flatMap((e) => e.charge?.modelId ?? []),
    ['local', 'local', 'local', 'a', 'local', 'a'],
  )
  assert.ok(r.events.some((e) => e.kind === 'issue' && e.text.includes('独立审核员')))
  assert.equal(
    r.events.some((e) => e.exchange === 'question'),
    false,
  )
  assert.ok(
    r.events
      .filter((e) => e.route)
      .every((e) => (e.route!.family === 'OpenAI') === (e.to === 'reviewer')),
  )
})
test('reserving a reviewer rejects same-operator aliases, custom gateways, pin conflicts and no budget', (t) => {
  const opt = setup(t, [], { independentReview: true, budget: 5 })
  const api = { ...defaultProfile('api', 'openai'), input: 1, output: 2 }
  for (const alias of ['openai', 'compatible'] as const) {
    assert.throws(
      () => new Engine({ ...opt, profiles: [...opt.profiles, { ...api, provider: alias }] }),
      /独立审核/,
    )
  }
  const profiles = [...opt.profiles, { ...api, provider: 'qwen' as const }]
  assert.doesNotThrow(() => new Engine({ ...opt, profiles }))
  assert.throws(() => new Engine({ ...opt, profiles, spec: { ...opt.spec, budget: 0 } }), /独立审核/)
  assert.throws(
    () =>
      new Engine({
        ...opt,
        profiles,
        spec: {
          ...opt.spec,
          assignments: [
            { role: 'reviewer', model: 'a' },
            { role: 'developer', model: 'a' },
          ],
        },
      }),
    /独立审核/,
  )
})
test('a reserved reviewer failure never routes to the writer', async (t) => {
  const opt = setup(
    t,
    [
      one,
      output(),
      () => {
        throw new ConnectionBlocked('unavailable')
      },
    ],
    { independentReview: true },
  )
  opt.profiles.push(defaultProfile('local', 'ollama'))
  const r = await new Engine(opt).start()
  assert.equal(r.stage, 'failed')
  assert.equal(r.error, 'unavailable')
  assert.equal(r.calls, 3)
})
test('explicit all-member participation rejects an incomplete plan and enforces the minimum call allowance', async (t) => {
  const opt = setup(t, [one, plan, output(), output('two', 'two.md'), review], {
    workers: ['developer', 'analyst'],
    includeAll: true,
  })
  assert.throws(() => new Engine({ ...opt, spec: { ...opt.spec, calls: 3 } }), /全员参与/)
  assert.throws(() => new Engine({ ...opt, spec: { ...opt.spec, workers: undefined } }), /全员参与/)
  const r = await new Engine(opt).start()
  assert.equal(r.stage, 'approval', r.error)
  assert.equal(r.calls, 5)
  assert.deepEqual(
    r.jobs.map((j) => j.role),
    ['developer', 'analyst'],
  )
})
test('transient provider waits are cancellable and consume neither calls nor dispatches while paused', async (t) => {
  const busy = () => {
    throw new RetryLater('throttled', 50)
  }
  const opt = setup(t, [busy, one, output(), review])
  const engine = new Engine(opt)
  opt.save = (r) => {
    if (r.events.at(-1)?.waitUntil) engine.pause()
  }
  const done = engine.start()
  for (let i = 0; i < 100 && !engine.run.paused; i++) await delay(10)
  assert.ok(engine.run.paused)
  await delay(90)
  assert.equal(engine.run.calls, 1)
  engine.resume()
  const final = await done
  assert.equal(final.stage, 'approval', final.error)
  assert.equal(final.calls, 4)

  const blocked = setup(t, [
    () => {
      throw new RetryLater('wait', 60_000)
    },
  ])
  const stopping = new Engine(blocked)
  blocked.save = (r) => {
    if (r.events.at(-1)?.waitUntil) stopping.stop()
  }
  const stopped = await stopping.start()
  assert.equal(stopped.stage, 'stopped')
  assert.equal(stopped.calls, 1)
})
test('temporary role assignments enforce a local author and subscription reviewer for one run', async (t) => {
  const local = randomUUID(),
    sub = randomUUID()
  const assignments = [
    { role: 'leader', model: local },
    { role: 'developer', model: local },
    { role: 'reviewer', model: sub },
  ]
  const opt = setup(t, [one, output(), review], { assignments, workers: ['developer'] })
  opt.profiles = [defaultProfile(sub), { ...defaultProfile(local, 'ollama'), model: 'local' }]
  const r = await new Engine(opt).start()
  assert.equal(r.stage, 'approval')
  assert.deepEqual(
    r.events.flatMap((e) => (e.charge ? [e.charge.billing] : [])),
    ['local', 'local', 'subscription'],
  )
  assert.equal(opt.roles.find((r) => r.id === 'reviewer')?.pin, null)
  assert.deepEqual(previousModels(r), [sub, local])
  assert.deepEqual(previousModels({ ...r, authorizedModels: undefined }), [local, sub])
  assert.deepEqual(previousModels({ ...r, authorizedModels: undefined, events: [] }), [])
  assert.ok(requestSchema.safeParse(opt.spec).success)
  assert.ok(
    !requestSchema.safeParse({ ...opt.spec, assignments: [...assignments, assignments[0]] }).success,
  )
  const locked = opt.roles.map((r) => (r.id === 'reviewer' ? { ...r, pin: local } : r))
  assert.throws(() => new Engine({ ...opt, roles: locked }), /指定的模型/)
  assert.throws(() => new Engine({ ...opt, profiles: [opt.profiles[1]] }), /指定的模型/)
  assert.throws(() => new Engine({ ...opt, spec: { ...opt.spec, workers: ['designer'] } }), /指定的模型/)
  assert.throws(() => new Engine({ ...opt, spec: { ...opt.spec, localOnly: true } }), /仅限本地/)
})
test('a failed assigned model cannot fall through to another approved provider for the role', async (t) => {
  const opt = setup(
    t,
    [
      () => {
        throw new ConnectionBlocked('unavailable')
      },
    ],
    { assignments: [{ role: 'leader', model: 'a' }] },
  )
  opt.profiles.push(defaultProfile('b', 'ollama'))
  const r = await new Engine(opt).start()
  assert.equal(r.stage, 'failed')
  assert.equal(r.calls, 1)
  assert.equal(r.events.find((e) => e.charge)?.charge?.modelId, 'a')
})
test('auto mode still needs approval for code, rejection never writes', async (t) => {
  const opt = setup(t, [one, output('x', 'x.ts'), review], { mode: 'auto' })
  const r = await new Engine(opt).start()
  assert.equal(r.stage, 'approval')
  approve(r, opt.project, false)
  assert.equal(r.delivery, undefined)
  assert.equal(r.stage, 'rejected')
  assert.deepEqual(readdirSync(opt.project.root), [])
})
test('invalid result reroutes, receipt survives parse error, stop prevents delivery', async (t) => {
  const opt = setup(t, [
    { bad: 1 },
    one,
    async (_: string, s: AbortSignal) => {
      await delay(1000, null, { signal: s })
      return output()
    },
  ])
  opt.profiles.push(defaultProfile('b'))
  const engine = new Engine(opt)
  const result = engine.start()
  await delay(50)
  engine.stop()
  const r = await result
  assert.equal(r.stage, 'stopped')
  assert.equal(r.calls, 3)
  assert.deepEqual(
    r.events
      .filter((e) => e.charge)
      .slice(0, 2)
      .map((e) => e.charge?.modelId),
    ['a', 'b'],
  )
  assert.equal(totals(r).input, 60)
  assert.deepEqual(readdirSync(opt.project.root), [])
})
test('pause drains in-flight calls, prevents new calls, then resumes', async (t) => {
  const opt = setup(t, [
    async () => {
      await delay(20)
      return one
    },
    output(),
    review,
  ])
  const engine = new Engine(opt),
    result = engine.start()
  await delay(5)
  engine.pause()
  await delay(45)
  assert.equal(engine.run.calls, 1)
  engine.resume()
  assert.equal((await result).stage, 'approval')
})
test('read-only policy, hard call cap and API reservation all fail closed', async (t) => {
  const opt = setup(t, [one, output(), output()], { calls: 3, allowFiles: false })
  const r = await new Engine(opt).start()
  assert.equal(r.stage, 'failed')
  assert.equal(r.calls, 3)
  assert.deepEqual(readdirSync(opt.project.root), [])
  const metered = setup(
    t,
    [
      plan,
      async () => {
        await delay(5)
        return output()
      },
    ],
    { budget: 0.005 },
  )
  metered.profiles = [{ ...defaultProfile('paid', 'openai'), input: 0.01, output: 1, model: 'test' }]
  const paid = await new Engine(metered).start()
  assert.equal(paid.stage, 'failed')
  assert.match(paid.error!, /预算/)
  assert.equal(paid.calls, 2)
  assert.equal(paid.reserved, 0)
})

test('emergency stop joins every outstanding worker before publishing a final state', async (t) => {
  let started = 0,
    settled = 0
  const slow = (ms: number) => async (_: string, signal: AbortSignal) => {
    started++
    await new Promise<void>((r) => signal.addEventListener('abort', () => r(), { once: true }))
    await delay(ms)
    settled++
    return output()
  }
  const options = setup(t, [plan, slow(1), slow(90)])
  const engine = new Engine(options)
  const result = engine.start()
  while (started < 2) await delay(1)
  engine.pause()
  engine.stop()
  const run = await result
  assert.equal(run.stage, 'stopped')
  assert.equal(settled, 2)
  assert.equal(run.events.filter((e) => e.kind === 'usage').length, 3)
  assert.equal(run.events.at(-1)?.kind, 'issue')
  assert.equal(
    run.jobs.every((j) => j.state === 'stopped'),
    true,
  )
  assert.equal(run.reserved, 0)
})
test('failed worker cancels a sibling before it can spend more calls', async (t) => {
  let stopped = false
  const options = setup(
    t,
    [
      plan,
      async () => {
        await delay(15)
        return { bad: 1 }
      },
      async (_: string, signal: AbortSignal) => {
        try {
          await delay(250, null, { signal })
        } catch {
          stopped = true
        }
        return output()
      },
    ],
    { calls: 4 },
  )
  const run = await new Engine(options).start()
  assert.equal(run.stage, 'failed')
  assert.equal(stopped, true)
  assert.equal(run.jobs[0].state, 'failed')
  assert.equal(run.jobs[1].state, 'stopped')
  assert.equal(run.reserved, 0)
  assert.equal(readdirSync(options.project.root).length, 0)
})

test('reject planning and review boilerplate and retry with a real deliverable', async (t) => {
  const placeholder = { ...one, strategy: 'brief plan' }
  const opt = setup(t, [placeholder, one, output(), { ...review, feedback: 'audit findings' }, review])
  opt.profiles.push(defaultProfile('b'))
  const result = await new Engine(opt).start()
  assert.equal(result.stage, 'approval')
  assert.equal(result.events.filter((e) => e.kind === 'issue').length, 2)
  assert.equal(
    result.events.filter((e) => e.kind === 'message' && e.text === 'audit findings').length,
    0,
  )
})

test('a revision that claims a required file changed must contain the change before re-review', async (t) => {
  const rejection = {
    ...review,
    approved: false,
    feedback: 'Remove the extra period',
    mustChange: ['hello.md'],
  }
  const opt = setup(t, [one, output('Hello.'), rejection, output('Hello.'), output('Hello'), review])
  const result = await new Engine(opt).start()
  assert.equal(result.stage, 'approval', result.error)
  assert.equal(result.changes[0].content, 'Hello')
  assert.equal(result.events.filter((e) => e.kind === 'usage' && e.from === 'reviewer').length, 2)
  assert.equal(result.events.filter((e) => e.kind === 'issue' && e.text.includes('未修改')).length, 1)
})
test('two rejected reviews and a final rejection cannot write a file in auto mode', async (t) => {
  const rejected = {
    ...review,
    approved: false,
    feedback: 'wrong punctuation',
    mustChange: ['hello.md'],
  }
  const opt = setup(t, [one, output('A.'), rejected, output('B.'), rejected, output('C.'), rejected], {
    mode: 'auto',
  })
  const r = await new Engine(opt).start()
  assert.equal(r.stage, 'failed')
  assert.equal(r.revision, 2)
  assert.deepEqual(readdirSync(opt.project.root), [])
})

test('local-only scope is enforced in the engine even if a client passes a paid or subscription profile', async (t) => {
  const opt = setup(t, [one, output(), review], { localOnly: true, budget: 10 })
  assert.throws(() => new Engine(opt), /仅限本地/)
  opt.profiles = [{ ...defaultProfile('api', 'claude'), input: 1, output: 3 }]
  assert.throws(() => new Engine(opt), /仅限本地/)
  opt.profiles = [{ ...defaultProfile('local', 'ollama'), model: 'fixture' }]
  const result = await new Engine(opt).start()
  assert.equal(result.stage, 'approval')
  assert.ok(result.events.filter((e) => e.charge).every((e) => e.charge?.billing === 'local'))
})

test('a requested consultation has two real calls, uses the answer and runs once per selected pair', async (t) => {
  const opt = setup(
    t,
    [
      {
        ...plan,
        jobs: [
          ...plan.jobs,
          { id: 'c', role: 'developer', task: 'final check', level: 1, deps: ['a', 'b'] },
        ],
      },
      (text: string) => {
        assert.match(text, /Ask your colleague Analyst/)
        return { message: 'What precision should we use?' }
      },
      (text: string) => {
        assert.match(text, /What precision should we use/)
        return { message: 'two decimals' }
      },
      (text: string) => {
        assert.match(text, /"response":"two decimals"/)
        return output('17.50')
      },
      { message: 'figures checked' },
      { message: 'checked both summaries' },
      review,
    ],
    {
      calls: 7,
      parallel: 1,
      includeAll: true,
      workers: ['developer', 'analyst'],
      consultation: { from: 'developer', to: 'analyst' },
    },
  )
  const run = await new Engine(opt).start()
  assert.equal(run.stage, 'approval', run.error)
  assert.equal(run.calls, 7)
  assert.equal(run.changes[0].content, '17.50')
  assert.deepEqual(
    run.events
      .filter((e) => e.exchange === 'question' || e.exchange === 'answer')
      .map((e) => [e.from, e.to, e.text, e.sourceCall]),
    [
      ['developer', 'analyst', 'What precision should we use?', 2],
      ['analyst', 'developer', 'two decimals', 3],
    ],
  )
  assert.deepEqual(
    run.events.filter((e) => e.job === 'a' && e.route).map((e) => e.route!.activity),
    ['consult', 'answer', 'clarify'],
  )
})
test('a user-specified question cannot bypass review separation, worker selection or the call limit', (t) => {
  const spec = {
    workers: ['developer', 'analyst'],
    includeAll: true,
    consultation: { from: 'developer', to: 'analyst' },
  }
  for (const patch of [
    { calls: 5 },
    { includeAll: false },
    ...['developer', 'reviewer', 'unknown'].map((to) => ({ consultation: { from: 'developer', to } })),
  ]) {
    assert.throws(() => new Engine(setup(t, [], { ...spec, ...patch })), /指定问答/)
  }
})

const capped = {
  goal: '写一份不超过 5 字的公示，只交付 公示.txt。说明 1 kWh 的价格。',
  dialogueRounds: 3,
  folder: '',
  allowFiles: true,
}
const cappedPlan = { ...plan, jobs: [plan.jobs[0]] }
const notice = (s: string) => output(s, '公示.txt')
test('only explicit whole-file caps use local checks, counting nonspace Unicode code points', () => {
  assert.deepEqual(textRule(capped), { path: '公示.txt', max: 5 })
  assert.equal(checkDelivery(capped, notice('🏠 1 2\r\n元。').files), undefined)
  const issue = checkDelivery(capped, notice('🏠 1.2 元。').files)
  assert.match(issue!.feedback, /当前 6 个/)
  assert.deepEqual(issue!.mustChange, ['公示.txt'])
  for (const files of [[], notice(' \n').files, output('abc').files])
    assert.deepEqual(checkDelivery(capped, files)?.mustChange, ['公示.txt'])
  assert.deepEqual(checkDelivery(capped, [...notice('a').files, ...output('b').files])?.mustChange, [])
  for (const overrides of [
    { allowFiles: false },
    { folder: 'private' },
    { dialogueRounds: undefined },
    ...[
      '标题不超过 5 字，只交付 a.txt。',
      '一份不超过 5 字的摘要，正文自由，只交付 a.txt。',
      '写一份不超过 5 字的公示，只交付 a.txt 和 b.txt。',
      '总字数不超过 5 字，只交付 a.txt，另一份不超过 7 字。',
      '全文最多5字符，只交付 a.txt.md。',
      '全文最多5个字节，只交付 a.txt。',
      '全文最多5个字，只交付 a.txt.bak。',
      '每段最多5个字，只交付 a.txt。',
      '交付 a.txt，全文不超过5字。',
      '只交付 a.txt。',
      '全文最多5个字，只交付 ../a.txt。',
    ].map((goal) => ({ goal })),
  ])
    assert.equal(textRule({ ...capped, ...overrides })?.max, undefined, JSON.stringify(overrides))
})
test('a local rejection triggers a real repair and independent review, including after a restart', async (t) => {
  const responses = [
    cappedPlan,
    notice('123456'),
    (p: string) => {
      assert.match(p, /当前 6 个/)
      engine.shelve()
      return notice('12 元。')
    },
    (p: string) => {
      assert.match(p, /\(reviewer\)/)
      assert.match(p, /"content":"12 元。"/)
      return review
    },
  ]
  const opt = setup(t, responses, { ...capped, calls: 4 })
  const engine = new Engine(opt)
  const saved = await engine.start()
  assert.equal(saved.stage, 'shelved', saved.error)
  assert.equal(saved.calls, 3)
  assert.deepEqual(readdirSync(opt.project.root), [])
  const r = await new Engine({ ...opt, saved }).start()
  assert.equal(r.stage, 'approval', r.error)
  assert.equal(r.calls, 4)
  assert.equal(responses.length, 0)
  assert.equal(
    r.events.filter((e) => e.kind === 'issue' && e.from === 'system' && e.text.startsWith('本机核验'))
      .length,
    1,
  )
  assert.deepEqual(
    r.events.filter((e) => e.from === 'reviewer' && e.exchange).map((e) => e.exchange),
    ['approval'],
  )
  assert.equal(r.events.filter((e) => e.exchange === 'revision').length, 1)
  assert.equal(r.changes[0].content, '12 元。')
  assert.deepEqual(readdirSync(opt.project.root), [])
})
test('two overlong revisions or an exhausted call limit cannot auto-deliver', async (t) => {
  for (const calls of [3, 8]) {
    const opt = setup(t, [cappedPlan, notice('123456'), notice('1234567'), notice('12345678'), review], {
      ...capped,
      calls,
      mode: 'auto',
    })
    const r = await new Engine(opt).start()
    assert.equal(r.stage, 'failed')
    assert.match(r.error!, calls === 3 ? /调用次数上限/ : /两轮修订/)
    assert.ok(!r.events.some((e) => e.exchange === 'approval'))
    assert.deepEqual(readdirSync(opt.project.root), [])
    assert.equal(r.calls, Math.min(calls, 4))
  }
})

test('a local correction leaves room for two reviewer findings, consultation and restart within twelve calls', async (t) => {
  const feedback = (text: string, paths: string[] = []) => ({
    ...review,
    approved: false,
    feedback: text,
    mustChange: paths,
  })
  const planAndRepair = [
    cappedPlan,
    notice('计费 1.875'),
    notice('1.875'),
    feedback('Missing independent checks: unit and rounding'),
    { message: 'Unit mismatch', ask: { to: 'researcher', question: 'Convert Wh to kWh?' } },
    { message: '1875 Wh equals 1.875 kWh' },
    { message: 'Display precision', ask: { to: 'analyst', question: 'How to display 1.875 kWh?' } },
    { message: 'Show 1.88 but bill before rounding' },
    notice('1.875'),
    feedback('Apply display rules everywhere', ['公示.txt']),
    (p: string) => {
      assert.match(p, /Show 1.88 but bill before rounding/)
      assert.match(p, /Conclude now/)
      return notice('1.88')
    },
    review,
  ]
  const responses = planAndRepair.slice()
  const opt = setup(t, responses, { ...capped, calls: 12 })
  const snapshots: NonNullable<Setup['saved']>[] = []
  opt.save = (s) => {
    if (s.journal?.steps.length === snapshots.length + 1) snapshots.push(structuredClone(s))
  }
  const original = await new Engine(opt).start()
  assert.equal(original.stage, 'approval', original.error)
  assert.equal(snapshots.length, 12)
  assert.equal(original.revision, 3)
  const links = (r: typeof original) =>
    r.events.filter((e) => e.exchange).map((e) => [e.exchange, e.sourceCall, e.replyTo])
  const expected = links(original)
  assert.equal(expected.filter((e) => e[0] === 'question').length, 2)
  const dbPath = join(opt.base, 'recovery.db')
  for (const [i, snapshot] of snapshots.entries()) {
    const initial = new Store(dbPath)
    initial.saveRun(snapshot)
    initial.close()
    const next = new Store(dbPath)
    const saved = next.run(snapshot.id)!
    next.close()
    assert.equal(saved.stage, 'interrupted')
    const rest = planAndRepair.slice(i + 1)
    const r = await new Engine({
      ...opt,
      saved,
      save: () => {},
      invoke: async (_p, prompt) => {
        const reply = rest.shift()
        assert.ok(reply, 'unplanned request')
        return {
          text: JSON.stringify(typeof reply === 'function' ? reply(prompt) : reply),
          input: 30,
          output: 20,
        }
      },
    }).start()
    assert.equal(r.stage, 'approval', String(i + 1) + ' ' + r.error)
    assert.equal(rest.length, 0)
    assert.equal(r.calls, 12)
    assert.equal(r.changes[0].content, '1.88')
    assert.equal(r.events.filter((e) => e.kind === 'issue' && e.text.startsWith('本机核验')).length, 1)
    assert.deepEqual(links(r), expected)
  }
  assert.deepEqual(readdirSync(opt.project.root), [])
})
test('alternating local and reviewer findings stop after three total corrections', async (t) => {
  const reject = { ...review, approved: false, feedback: 'wrong precision' }
  const opt = setup(
    t,
    [
      cappedPlan,
      notice('123456'),
      notice('12345'),
      reject,
      notice('1234567'),
      notice('2345'),
      reject,
      review,
    ],
    { ...capped, mode: 'auto' },
  )
  const r = await new Engine(opt).start()
  assert.equal(r.stage, 'failed')
  assert.equal(r.revision, 3)
  assert.match(r.error!, /三轮修订/)
  assert.deepEqual(readdirSync(opt.project.root), [])
})

test('a single named text file is enforced even without a character count', () => {
  const spec = { ...capped, goal: '核对记录。只交付一个文本文件 greeting.txt，保留原文。' }
  assert.equal(textRule(spec)?.path, 'greeting.txt')
  assert.match(checkDelivery(spec, [])!.feedback, /内容不能为空/)
  assert.equal(checkDelivery(spec, output('ok', 'greeting.txt').files), undefined)
  for (const goal of [
    '请不要只交付 x.txt。',
    '只交付 x.txt 和 y.txt。',
    '只交付 x.txt，另交付 z.md。',
    '只读。只交付 x.txt。',
    '只交付 ../x.txt。',
    '只交付 x.txt.bak。',
    '只交付 x.txt，附上 y.txt。',
    '全文不超过 10 字，交付 x.txt。',
  ]) {
    assert.equal(textRule({ ...spec, goal }), undefined, goal)
  }
  const q = draftShape(true, ['analyst'], 'greeting.txt')
  assert.match(JSON.stringify(q), /greeting\.txt/)
  assert.match(JSON.stringify(q), /analyst/)
  assert.doesNotMatch(JSON.stringify(draftShape(false, ['analyst'], 'greeting.txt')), /greeting\.txt/)
})
test('a report containing a filename cannot stand in for its missing artifact, even on auto', async (t) => {
  const empty = { message: 'The result is hello. Saved to greeting.txt.', files: [] }
  const spec = { ...capped, goal: '只交付一个文本文件 greeting.txt，保留原文。' }
  const opt = setup(
    t,
    [
      cappedPlan,
      empty,
      (s: string) => {
        assert.match(s, /缺少有效内容/)
        return output('hello', 'greeting.txt')
      },
      review,
    ],
    spec,
  )
  const r = await new Engine(opt).start()
  assert.equal(r.stage, 'approval', r.error)
  assert.equal(r.calls, 4)
  assert.equal(r.changes[0]?.content, 'hello')
  assert.equal(r.events.filter((e) => e.exchange === 'approval').length, 1)
  assert.deepEqual(readdirSync(opt.project.root), [])
  const denied = setup(t, [cappedPlan, empty, empty, empty, empty], { ...spec, mode: 'auto' })
  const blocked = await new Engine(denied).start()
  assert.equal(blocked.stage, 'failed')
  assert.ok(!blocked.delivery)
  assert.deepEqual(readdirSync(denied.project.root), [])
})
test('generic roster text is rejected before fan-out while previously saved plans stay readable', async (t) => {
  const generic = {
    ...cappedPlan,
    jobs: [{ ...cappedPlan.jobs[0], task: defaults.find((r) => r.id === 'analyst')!.duty }],
  }
  const opt = setup(
    t,
    [
      generic,
      (p: string) => {
        assert.match(p, /通用职责/)
        return cappedPlan
      },
      notice('5元'),
      review,
    ],
    capped,
  )
  const r = await new Engine(opt).start()
  assert.equal(r.stage, 'approval', r.error)
  assert.equal(r.calls, 4)
  assert.equal(r.jobs.length, 1)
  assert.equal(r.jobs[0].task, 'alpha')
  assert.doesNotThrow(() => validatePlan(generic, defaults, 2))
})
