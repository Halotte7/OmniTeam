import {
  services,
  type Profile,
  type Role,
  type Stats,
  type Level,
  type Charge,
  type Run,
  type Usage,
} from '../shared'

export const maxOutput = 4096
// A permanent configuration error excludes only the failed connection for
// this run. Other approved providers can still pick up the same assignment.
export class ConnectionBlocked extends Error {}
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
  if (
    services[p.provider][1] !== 'api' ||
    !p.input ||
    !p.output ||
    usage.input == null ||
    usage.output == null
  )
    return undefined
  return (usage.input * p.input + usage.output * p.output) / 1e6
}
export function reservation(p: Profile, text: string) {
  if (services[p.provider][1] !== 'api') return 0
  return estimate(p, { input: Buffer.byteLength(text, 'utf8') + 1024, output: maxOutput }) ?? Infinity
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
  const options = profiles.flatMap((p) => {
    const s = stats[p.id] ?? initialStats(),
      reserve = reservation(p, text)
    if (
      !p.enabled ||
      excluded.has(p.id) ||
      s.blockedUntil > now ||
      !p.skills.includes(role.skill) ||
      (role.pin && p.id !== role.pin) ||
      reserve > free + 1e-9 ||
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
export function totals(run: Pick<Run, 'events'>) {
  const charges = run.events.map((e) => e.charge).filter((c): c is Charge => !!c)
  const api = charges.filter((c) => c.billing === 'api')
  const sum = (list: Charge[], f: (c: Charge) => number) => list.reduce((n, c) => n + f(c), 0)
  return {
    input: sum(charges, (c) => c.input ?? 0),
    output: sum(charges, (c) => c.output ?? 0),
    unknown: charges.filter((c) => c.input == null || c.output == null).length,
    reported: charges.filter((c) => c.input != null || c.output != null).length,
    subscription: charges.filter((c) => c.billing === 'subscription').length,
    api: api.length,
    spent: sum(api, (c) => c.actualUsd ?? c.estimate ?? c.reserved),
    estimate: sum(api, (c) => c.estimate ?? 0),
    actual:
      api.length && api.every((c) => c.actualUsd != null) ? sum(api, (c) => c.actualUsd!) : undefined,
    missing: api.filter((c) => c.estimate == null).length,
  }
}
