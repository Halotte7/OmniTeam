import {
  services,
  hasRates,
  type Profile,
  type Role,
  type Stats,
  type Level,
  type Charge,
  type Message,
  type Billing,
  type Run,
  type Usage,
} from '../shared'

export const maxOutput = 4096
// A permanent configuration error excludes only the failed connection for
// this run. Other approved providers can still pick up the same assignment.
export class ConnectionBlocked extends Error {}
// Authentication and account billing failures apply to all models that
// share the same saved credential. A missing model or a model ACL does not.
export class CredentialBlocked extends ConnectionBlocked {}
export class RetryLater extends Error {
  constructor(
    message: string,
    readonly waitMs: number,
  ) {
    super(message)
  }
}
export const initialStats = (): Stats => ({
  success: 0,
  failure: 0,
  latency: 0,
  blockedUntil: 0,
  streak: 0,
})
export function record(old: Stats | undefined, ok: boolean, ms: number, now = Date.now()): Stats {
  const s = { ...(old ?? initialStats()) }
  s[ok ? 'success' : 'failure']++
  s.latency = s.latency ? 0.7 * s.latency + 0.3 * ms : ms
  s.streak = ok ? 0 : s.streak + 1
  s.blockedUntil = s.streak >= 2 ? now + 60000 : 0
  return s
}
export function complexity(text: string): Level {
  if (
    text.length > 950 ||
    /架构|并发|安全|迁移|系统设计|证明|多阶段|architecture|security|migration|concurren|distributed/i.test(
      text,
    )
  )
    return 3
  return text.length > 100 ||
    /实现|构建|测试|开发|代码|分析|设计|build|implement|analy[sz]|\btest\b|design/i.test(text)
    ? 2
    : 1
}
export function estimate(p: Profile, usage: Usage) {
  if (services[p.provider][1] !== 'api' || !hasRates(p) || usage.input == null || usage.output == null)
    return undefined
  const tokens = usage.input
  const band = p.pricing?.bands?.findLast((b) => tokens >= b.from)
  return (tokens * (band?.input ?? p.input!) + usage.output * (band?.output ?? p.output!)) / 1e6
}
const encoder = new TextEncoder()
function reserveBytes(p: Profile, bytes: number) {
  if (services[p.provider][1] !== 'api') return 0
  return estimate(p, { input: bytes + 1024, output: maxOutput }) ?? Infinity
}
export function reservation(p: Profile, text: string) {
  return reserveBytes(p, encoder.encode(text).byteLength)
}
export function choose(
  profiles: Profile[],
  stats: Record<string, Stats>,
  role: Role,
  level: Level,
  text: string,
  free: number,
  excluded: Set<string>,
  now = Date.now(),
) {
  const bytes = encoder.encode(text).byteLength
  const options = profiles.flatMap((p) => {
    const s = stats[p.id] ?? initialStats(),
      reserve = reserveBytes(p, bytes)
    if (
      !p.enabled ||
      excluded.has(p.id) ||
      s.blockedUntil > now ||
      !p.skills.includes(role.skill) ||
      (role.pin && p.id !== role.pin) ||
      (free <= 0 && services[p.provider][1] === 'api') ||
      reserve > free + 1e-12 ||
      !Number.isFinite(reserve)
    )
      return []
    const reliability = (s.success + 3) / (s.success + s.failure + 4)
    const score =
      30 * reliability -
      12 * Math.abs(p.tier - level) -
      (p.tier < level ? 10 : 0) -
      12 * Math.min(1, s.latency / 90000) -
      (level === 1 ? 12 : level === 2 ? 6 : 2) * Math.log2(1 + reserve * 30) -
      7 * s.streak
    return [{ p, reserve, score }]
  })
  return options.sort((a, b) => b.score - a.score)[0]
}
export type CallEntry = {
  role: string
  model: string
  billing: Billing
  route?: Message['route']
  charge?: Charge
  job?: string
  started?: number
  ended?: number
}

// Parallel requests can finish out of order. A crash can leave a route with no
// receipt. Keep that dispatch visible without booking its reservation twice.
export function callLog(run: Pick<Run, 'events'>) {
  const calls: CallEntry[] = []
  const pending = new Map<number, CallEntry>()
  for (const e of run.events) {
    if (e.route) {
      const entry = {
        role: e.to,
        model: e.route.model,
        billing: e.route.billing,
        route: e.route,
        job: e.job,
        started: e.at,
      }
      calls.push(entry)
      pending.set(e.route.sequence, entry)
    }
    if (e.charge) {
      const seq = e.charge.sequence
      const request = seq == null ? undefined : pending.get(seq)
      if (request && seq != null && request.billing === e.charge.billing) {
        request.ended = e.at
        request.charge = e.charge
        if (e.text) request.model = e.text
        pending.delete(seq)
      } else {
        calls.push({
          role: e.from,
          model: e.text,
          billing: e.charge.billing,
          charge: e.charge,
          job: e.job,
          ended: e.at,
        })
      }
    }
  }
  return calls
}
// Wall time with two or more measured calls. Three parallel calls count once.
export function overlapMs(entries: CallEntry[]) {
  const edges: { at: number; delta: number }[] = []
  for (const call of entries) {
    if (call.started == null || call.ended == null || call.ended <= call.started) continue
    edges.push({ at: call.started, delta: 1 }, { at: call.ended, delta: -1 })
  }
  let concurrent = 0,
    last = 0,
    total = 0
  for (const edge of edges.sort((a, b) => a.at - b.at)) {
    if (concurrent >= 2) total += edge.at - last
    concurrent += edge.delta
    last = edge.at
  }
  return total
}
export function totals(run: Pick<Run, 'events'>) {
  const calls = callLog(run)
  const charges = run.events.map((e) => e.charge).filter((c): c is Charge => !!c)
  const api = charges.filter((c) => c.billing === 'api')
  const outstanding = calls.filter((c) => !c.charge)
  const openApi = outstanding.filter((c) => c.billing === 'api').length
  const sum = (list: Charge[], f: (c: Charge) => number) => list.reduce((n, c) => n + f(c), 0)
  return {
    input: sum(charges, (c) => c.input ?? 0),
    output: sum(charges, (c) => c.output ?? 0),
    hasInput: charges.some((c) => c.input != null),
    hasOutput: charges.some((c) => c.output != null),
    unknown: outstanding.length + charges.filter((c) => c.input == null || c.output == null).length,
    pending: outstanding.length,
    reported: charges.filter((c) => c.input != null || c.output != null).length,
    subscription: calls.filter((c) => c.billing === 'subscription').length,
    local: calls.filter((c) => c.billing === 'local').length,
    api: api.length + openApi,
    spent: sum(api, (c) => c.actualUsd ?? c.estimate ?? c.reserved),
    estimate: sum(api, (c) => c.estimate ?? 0),
    actual:
      api.length && !openApi && api.every((c) => c.actualUsd != null)
        ? sum(api, (c) => c.actualUsd!)
        : undefined,
    missing: openApi + api.filter((c) => c.estimate == null).length,
  }
}
