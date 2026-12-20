import { useEffect, useState, useRef, useLayoutEffect } from 'react'
import { ChevronRight, Timer } from 'lucide-react'
import { callLog, overlapMs, totals, type CallEntry } from '../core/router'
import { callLimit, activities, channel, live, type Run, type Snapshot } from '../shared'
import { Avatar, formatTime, member, usd } from './common'
import { RunQuota } from './quota'

const count = (n?: number) => (n == null ? '—' : n.toLocaleString('en-US'))
function duration(ms: number) {
  return ms < 1000 ? Math.round(ms) + ' ms' : (ms / 1000).toFixed(1) + ' 秒'
}
function cost(c: CallEntry) {
  if (c.billing !== 'api') return channel[c.billing]
  if (c.charge?.actualUsd != null) return usd(c.charge.actualUsd)
  if (c.charge?.estimate != null) return '估算 ' + usd(c.charge.estimate)
  return '费用未知'
}

export function Usage({
  r,
  s,
  highlight,
  open,
}: {
  r: Run
  s: Snapshot
  highlight?: { sequence: number; event: number }
  open: (index: number) => void
}) {
  const linked = useRef<HTMLDetailsElement>(null)
  useLayoutEffect(() => {
    const row = linked.current
    if (!row) return
    row.open = true
    row.scrollIntoView({ block: 'center' })
    row.querySelector('summary')?.focus({ preventScroll: true })
  }, [highlight])
  const log = callLog(r),
    t = totals(r),
    measured = overlapMs(log)
  const [now, tick] = useState(Date.now)
  const active = live(r.stage) && log.some((e) => !e.charge && !e.route?.lost)
  useEffect(() => {
    if (!active) return
    const timer = setInterval(() => tick(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [active])
  const starts = log.flatMap((c) => (c.started == null ? [] : [c.started]))
  const start = starts.length ? Math.min(...starts) : r.created
  const end = Math.max(start + 1, active ? now : start, ...log.map((c) => c.ended ?? c.started ?? start))
  const token = (n: number, reported: boolean) => (reported ? count(n) : '—')
  return (
    <section className="usageview">
      <div className="callstats">
        <div>
          <small>已派发 / 上限</small>
          <strong>
            {r.calls} / {callLimit(r)}
          </strong>
        </div>
        <div>
          <small>输入 Token</small>
          <strong>{token(t.input, t.hasInput)}</strong>
        </div>
        <div>
          <small>输出 Token</small>
          <strong>{token(t.output, t.hasOutput)}</strong>
        </div>
        <div>
          <small>API 实际费用</small>
          <strong>{!t.api ? '未调用' : t.actual == null ? '未知' : usd(t.actual)}</strong>
        </div>
      </div>
      <div className="callnotes">
        <p>
          本地 {t.local} 次　订阅 {t.subscription} 次　API {t.api} 次
          {r.restarts ? '　续跑 ' + r.restarts + ' 次' : ''}
          {r.additionalCalls && '　已批准追加 ' + r.additionalCalls + ' 次'}
        </p>
        {t.subscription > 0 && (
          <p>
            <RunQuota s={s} r={r} />
          </p>
        )}
        {t.unknown > 0 && <p>有 {t.unknown} 次用量不全，仅汇总已返回的数值。</p>}
        {(!!t.api || !!r.spec.budget) && (
          <p>
            API 预算 {usd(r.spec.budget)} · 预留 {usd(r.reserved)} · 估算
            {t.missing === t.api ? '未知' : usd(t.estimate) + (t.missing ? '（部分）' : '')}
            。以服务商账单为准。
          </p>
        )}
      </div>
      <div className="row callcaption">
        <h3>调用时间线</h3>
        <div className="fill" />
        {measured > 0 && (
          <span title="至少两个调用同时进行的时长，仅统计有派发和回执时间的调用">
            <Timer size={14} />
            并行 {duration(measured)}
          </span>
        )}
      </div>
      {!log.length ? (
        <p>等待首次派发。</p>
      ) : (
        <>
          <div className="call-grid callhead" aria-hidden>
            <span>成员</span>
            <div className="callaxis">
              <span>0 秒</span>
              <span>{duration(end - start)}</span>
            </div>
            <span>耗时</span>
            <span>计费</span>
          </div>
          {log.map((entry, i) => {
            const { charge: c, route, started, ended } = entry
            const pending = !c && !route?.lost && active
            const origin = started
            const until = ended ?? (pending ? end : undefined)
            const pct = (v: number) =>
              Math.min(100, Math.max(0, ((v - start) * 100) / (end - start))) + '%'
            const focused = !!highlight && route?.sequence === highlight.sequence
            const event = focused
              ? highlight.event
              : route
                ? r.events.findIndex((e) => e.sourceCall === route.sequence)
                : -1
            const state = pending ? '等待回执' : !c ? '回执缺失' : c.ok ? '已完成' : '未成功'
            return (
              <details
                key={i}
                ref={focused ? linked : undefined}
                className={
                  'callitem ' +
                  (focused ? 'targeted ' : '') +
                  (pending ? 'waiting' : !c?.ok ? 'unconfirmed' : '')
                }
              >
                <summary className="call-grid">
                  <span className="callname">
                    <ChevronRight size={13} />
                    <Avatar id={entry.role} size={24} />
                    <b>{member(r, entry.role)}</b>
                  </span>
                  <span className="callbar" title={state + ' · ' + (entry.model || '未报告模型')}>
                    {origin != null && until != null && (
                      <i
                        style={{
                          insetInlineStart: pct(origin),
                          width: pct(start + Math.max(until - origin, 0)),
                        }}
                      />
                    )}
                  </span>
                  <span>{c ? duration(c.ms) : pending ? '进行中' : '未知'}</span>
                  <span>{cost(entry)}</span>
                </summary>
                <div className="callinfo">
                  <strong>
                    {route && '#' + route.sequence + ' · '}
                    {route?.activity && activities[route.activity] + ' · '}
                    {state} · {entry.model || '未报告模型'}
                  </strong>
                  <div>
                    {started != null && '派发 ' + formatTime(started)}
                    {ended != null && '　回执 ' + formatTime(ended)}
                    {entry.job && '　分工 ' + entry.job}
                  </div>
                  {route && (
                    <div>
                      需求 L{route.level} → 选用 L{route.tier} ·{' '}
                      {route.retry ? '重试 ' + route.retry : '首次派发'} · {route.model}
                    </div>
                  )}
                  <div>
                    输入 {count(c?.input)}　输出 {count(c?.output)}
                    {c?.cached != null && '　缓存输入 ' + count(c.cached)}
                  </div>
                  {event >= 0 && (
                    <button className="bare jump-message" onClick={() => open(event)}>
                      {focused ? '回到这条消息' : '查看对应消息'}
                    </button>
                  )}
                  {c?.billing === 'api' && (
                    <div>
                      实际 {c.actualUsd == null ? '未知' : usd(c.actualUsd)}　估算{' '}
                      {c.estimate == null ? '未知' : usd(c.estimate)}
                    </div>
                  )}
                </div>
              </details>
            )
          })}
          <small className="usagehint">
            展开任一调用，查看模型、路由等级和回执。横条表示从派发到收到回执的时间。
          </small>
        </>
      )}
    </section>
  )
}
