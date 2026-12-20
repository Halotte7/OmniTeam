import { useEffect, useState } from 'react'
import { callLog } from '../core/router'
import { live, validLimits, type CodexLimits, type Run, type Snapshot } from '../shared'

const time = (at: number) =>
  new Date(at).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })
function duration(minutes?: number) {
  if (!minutes) return '额度'
  if (minutes % 1440 === 0) return minutes / 1440 + ' 天'
  if (minutes % 60 === 0) return minutes / 60 + ' 小时'
  return minutes + ' 分钟'
}

function useSnapshot(data?: CodexLimits) {
  const [at, tick] = useState(Date.now)
  const now = Math.max(Date.now(), at)
  const current = validLimits(data, now)
  const expiry = current
    ? Math.min(
        current.at + 600000,
        ...current.windows.map((w) => (w.resetsAt ? w.resetsAt * 1000 : Infinity)),
      )
    : 0
  useEffect(() => {
    if (!expiry) return
    const timer = setTimeout(() => tick(Date.now()), Math.max(0, expiry - Date.now() + 50))
    return () => clearTimeout(timer)
  }, [expiry])
  return current
}
export function Quota({ s, id }: { s: Snapshot; id: string }) {
  const data = useSnapshot(s.codexLimits?.[id])
  if (!data) return <span title={s.limitsIssue?.[id]}>额度未知</span>
  return (
    <span className="quotas" title="官方查询结果，最多保留十分钟，达到重置时间后自动隐藏。">
      {data.windows.map((w, i) => (
        <span key={i} className="quotaitem">
          {duration(w.windowDurationMins)}已用 {w.usedPercent}%
          <meter min="0" max="100" value={w.usedPercent} aria-label="已用比例" />
          {w.resetsAt != null &&
            ' · ' +
              new Date(w.resetsAt * 1000).toLocaleString('zh-CN', {
                month: 'numeric',
                day: 'numeric',
                hour: '2-digit',
                minute: '2-digit',
              }) +
              ' 重置'}
        </span>
      ))}
      <span>官方快照 · {time(data.at)}</span>
    </span>
  )
}
export function RunQuota({ s, r, compact = false }: { s: Snapshot; r: Run; compact?: boolean }) {
  const ids = [
    ...new Set(
      r.events.filter((e) => e.charge?.billing === 'subscription').map((e) => e.charge!.modelId),
    ),
  ]
  const data = useSnapshot(ids.length === 1 ? s.codexLimits?.[ids[0]] : undefined)
  if (r.spec.localOnly) return <>仅限本地</>
  const missing = callLog(r).filter((entry) => entry.billing === 'subscription' && !entry.charge)
  if (missing.length)
    return <>{live(r.stage) && missing.some((c) => !c.route?.lost) ? '等待订阅回执' : '缺少订阅回执'}</>
  if (!data)
    return <>{ids.length > 1 ? '多条订阅 · 分别查询' : ids.length ? '订阅额度未知' : '未调用订阅'}</>
  const info = data.windows.map((w) => duration(w.windowDurationMins) + '已用 ' + w.usedPercent + '%')
  const title = 'Codex · ' + time(data.at) + ' 快照 · ' + info.join(' / ')
  return <span title={title}>{compact ? info[0] + ' · ' + time(data.at) : title}</span>
}
