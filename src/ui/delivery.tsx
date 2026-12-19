import { useState, useEffect, useRef } from 'react'
import { CircleCheck, FileCheck2, RefreshCw, TriangleAlert } from 'lucide-react'
import type { DiskCheck, DiskState, Run } from '../shared'
import { act, formatTime } from './common'

const status: Record<DiskState, string> = {
  ready: '可写入',
  verified: '与审核稿一致',
  missing: '文件缺失',
  changed: '内容已变化',
  occupied: '已有同名文件',
  blocked: '无法安全读取',
}
const matches = (state: DiskState) => state === 'ready' || state === 'verified'

export function useDiskCheck(r: Run) {
  const sequence = useRef(0)
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<{ stage: Run['stage']; check: DiskCheck }>()
  const [issue, setIssue] = useState('')
  const active = r.changes.length > 0 && (r.stage === 'approval' || r.stage === 'done')
  const snapshot = result?.stage === r.stage ? result.check : undefined
  async function refresh() {
    if (!active) return false
    const n = ++sequence.current
    setBusy(true)
    setIssue('')
    try {
      const check: DiskCheck = await act('checkDisk', r.id)
      if (sequence.current !== n) return false
      setResult({ stage: r.stage, check })
      return check.files.length === r.changes.length && check.files.every((f) => matches(f.state))
    } catch {
      if (sequence.current === n) {
        setResult(undefined)
        setIssue('暂时无法核对，请重新打开本轮任务。')
      }
      return false
    } finally {
      if (sequence.current === n) setBusy(false)
    }
  }
  useEffect(() => {
    setIssue('')
    setBusy(false)
    setResult(undefined)
    if (r.stage === 'approval') void refresh()
    return () => {
      sequence.current++
    }
  }, [r.id, r.stage])
  return { active, refresh, snapshot, busy, issue }
}

export function DeliveryReceipt({ r, disk }: { r: Run; disk: ReturnType<typeof useDiskCheck> }) {
  if (!disk.active) return null
  const { snapshot, busy, issue, refresh } = disk
  const before = r.stage === 'approval'
  const problems = snapshot?.files.filter((f) => !matches(f.state)) ?? []
  const bad = !!problems.length || !!issue
  const n = r.changes.length
  const title =
    issue ||
    (bad
      ? problems.length + ' 个文件需要处理'
      : snapshot
        ? before
          ? n + ' 个文件可写入'
          : n + ' 个文件与审核稿一致'
        : before
          ? '正在核对项目文件'
          : r.delivery
            ? '已写入并核对 ' + n + ' 个文件'
            : '已写入 ' + n + ' 个文件')
  const detail = snapshot
    ? '核对时间 ' + formatTime(snapshot.at)
    : r.delivery
      ? (r.delivery.source === 'approval' ? '批准写入' : '自动写入') + ' · ' + formatTime(r.delivery.at)
      : '仅在本地核对'
  return (
    <section
      className={'receipt' + (bad ? ' conflict' : '')}
      aria-label={before ? '写入前检查' : '写入回执'}
    >
      <div className="row">
        {bad ? <TriangleAlert /> : before ? <FileCheck2 /> : <CircleCheck />}
        <div className="fill" role="status">
          <strong>{title}</strong>
          <small>
            {detail}
            {bad && before ? ' · 已阻止写入，请核对项目后重试。' : ''}
          </small>
        </div>
        <button className="bare" onClick={() => void refresh()} disabled={busy}>
          <RefreshCw />
          {busy ? '核对中' : before ? '重新核对' : '核对现状'}
        </button>
      </div>
      {problems.map((f) => (
        <div className="disk-issue" key={f.path}>
          <span>{f.path}</span>
          <b>{status[f.state]}</b>
        </div>
      ))}
      {!before && !bad && (
        <details>
          <summary>查看写入清单</summary>
          {r.changes.map((c) => (
            <div className="disk-file" key={c.path}>
              <span>{c.path}</span>
              <small>
                {c.before === null ? '新增' : '修改'} · UTF-8 ·{' '}
                {new TextEncoder().encode(c.content).length} 字节
              </small>
            </div>
          ))}
        </details>
      )}
    </section>
  )
}
