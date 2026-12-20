import { useEffect, useState } from 'react'
import { ArrowDownRight, Clock3, GitFork } from 'lucide-react'
import { channel, live, type Job, type Run } from '../shared'
import { totals } from '../core/router'
import { Avatar, member } from './common'

import { stateName } from '../core/activity'
function elapsed(ms: number) {
  const seconds = Math.max(0, Math.floor(ms / 1000))
  if (seconds < 60) return seconds + ' 秒'
  if (seconds >= 3600)
    return Math.floor(seconds / 3600) + ' 小时 ' + Math.floor((seconds % 3600) / 60) + ' 分'
  return Math.floor(seconds / 60) + ' 分 ' + String(seconds % 60).padStart(2, '0') + ' 秒'
}
export function Elapsed({
  start,
  end,
  short,
  active,
}: {
  start: number
  end?: number
  short?: boolean
  active?: boolean
}) {
  const [now, tick] = useState(Date.now)
  useEffect(() => {
    if (end != null) return
    const timer = setInterval(() => tick(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [end])
  const seconds = Math.max(0, Math.floor(((end ?? now) - start) / 1000))
  if (short)
    return (
      <time title="本次调用等待时间">
        {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}
      </time>
    )
  return (
    <time
      className="runtime"
      title={active ? '累计运行时间，排除已暂存、离线和空闲暂停的时间' : '实际经过时间，包含暂停'}
    >
      <Clock3 size={13} />
      {elapsed((end ?? now) - start)}
    </time>
  )
}
function statusOf(r: Run, j: Job) {
  const pending = j.deps.filter((id) => r.jobs.find((x) => x.id === id)?.state !== 'done')
  if (j.state === 'queued' && pending.length) return '等待 ' + pending.join('、')
  if (j.state === 'running' && r.paused) return '暂停派发'
  return stateName[j.state]
}

export function WorkPlan({ r, select }: { r: Run; select: (id: string) => void }) {
  const plan = r.events.find((e) => e.from === 'leader' && e.to === 'team' && e.kind === 'message')
  return (
    <div className="workplan">
      <div className="row plan-title">
        <GitFork size={17} />
        <h3>{r.jobs.length ? '任务分工' : '等待团队方案'}</h3>
        <div className="fill" />
        <small>并行上限 {r.spec.parallel}</small>
      </div>
      <p>{plan?.text || (live(r.stage) ? '负责人正在规划成员和任务依赖。' : '本轮未生成有效方案。')}</p>
      {r.jobs.map((j) => {
        const events = r.events.filter((e) => e.job === j.id)
        const summary = totals({ events })
        const calls = events.filter((e) => e.kind === 'route').length
        const route = events.findLast((e) => e.kind === 'route' && e.to === j.role)?.route
        return (
          <section className="job" key={j.id}>
            <div className="row">
              <Avatar id={j.role} size={28} />
              <strong>{member(r, j.role)}</strong>
              <span className="job-id">{j.id}</span>
              <span className={j.state}>{statusOf(r, j)}</span>
              <div className="fill" />
              {j.started && <Elapsed start={j.started} end={j.ended ?? r.ended} />}
            </div>
            <p>{j.task}</p>
            <div className="row jobmeta">
              <span>需求 L{j.level}</span>
              {j.deps.length ? (
                <span>
                  <ArrowDownRight size={12} />
                  依赖{' '}
                  {j.deps
                    .map((id) => id + ' · ' + member(r, r.jobs.find((x) => x.id === id)!.role))
                    .join('、')}
                </span>
              ) : (
                <span>独立任务</span>
              )}
              {route ? (
                <span>
                  {route.model} · L{route.tier} · {channel[route.billing]}
                </span>
              ) : (
                j.model && <span>{j.model}</span>
              )}
            </div>
            {j.summary && (
              <details>
                <summary>成员交付</summary>
                <p>{j.summary}</p>
              </details>
            )}
            <div className="row jobfoot">
              <small>
                {calls} 次调度 ·{' '}
                {summary.reported
                  ? (summary.input + summary.output).toLocaleString() +
                    ' Token' +
                    (summary.unknown ? '（部分）' : '')
                  : 'Token 未知'}
              </small>
              <div className="fill" />
              <button className="bare" onClick={() => select(j.id)}>
                查看交接
              </button>
            </div>
          </section>
        )
      })}
    </div>
  )
}
