import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  Aperture,
  Blocks,
  BookOpen,
  ChartNoAxesCombined,
  CodeXml,
  Check,
  Copy as CopyIcon,
  Compass,
  Feather,
  Pause,
  Archive,
  Play,
  ScanSearch,
  ShieldCheck,
  Square,
  UserRound,
  X,
} from 'lucide-react'
import { live, stageNames, type Run, type Snapshot } from '../shared'
export const act = window.omni.act
export const icons: Record<string, typeof Aperture> = {
  leader: Compass,
  architect: Blocks,
  analyst: ChartNoAxesCombined,
  designer: Feather,
  reviewer: ShieldCheck,
  developer: CodeXml,
  researcher: ScanSearch,
  team: BookOpen,
  user: UserRound,
}
export function Avatar({ id, size = 32 }: { id: string; size?: number }) {
  const Icon = icons[id] || Aperture
  return (
    <i className={'avatar ' + id} style={{ height: size, width: size }}>
      <Icon size={size * 0.55} />
    </i>
  )
}
export const pretty = (s: string) =>
  s
    .split(',')
    .map((w) => ({ user: '你', system: '调度器', team: '团队' })[w] || w)
    .join('、')
export const member = (r: Run, id: string) =>
  id
    .split(',')
    .map((k) => r.roles.find((role) => role.id === k)?.name || pretty(k))
    .join('、')
export const conciseModel = (model: string) =>
  model.replace(/ \(127\.0\.0\.1:\d+\)$/, '').replace(' / ', ' · ')
export const incoming = (bytes: number) =>
  '已收 ' + (bytes < 1024 ? bytes + ' B' : (bytes / 1024).toFixed(1) + ' KiB')
export const formatTime = (at: number) => new Date(at).toLocaleTimeString('zh-CN', { hour12: false })
export const usd = (n: number) => '$' + (n === 0 ? '0.00' : n < 0.0001 ? '<0.0001' : n.toFixed(4))
export function Modal({
  name,
  close,
  children,
}: {
  name: string
  close: () => void
  children: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current!
    d.showModal()
    return () => d.close()
  }, [])
  return (
    <dialog
      ref={ref}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      aria-label={name}
    >
      <div className="modaltitle row">
        <h2>{name}</h2>
        <button className="bare icon" aria-label="关闭" onClick={close}>
          <X />
        </button>
      </div>
      <div className="modalbody">{children}</div>
    </dialog>
  )
}
export function Controls({ run, compact = false }: { run: Run; compact?: boolean }) {
  if (!live(run.stage)) return null
  return (
    <div className="row controls">
      {!run.shelving && (
        <>
          <button
            title={run.paused ? '恢复' : '暂停派发'}
            onClick={() => act(run.paused ? 'resume' : 'pause')}
          >
            {run.paused ? <Play /> : <Pause />}
            {!compact && (run.paused ? '恢复' : '暂停')}
          </button>
          <button
            className="park"
            title="收齐在途回复后暂存，可稍后继续"
            aria-label="暂存任务"
            onClick={() => act('shelve', run.id)}
          >
            <Archive />
            {!compact && '暂存'}
          </button>
        </>
      )}
      <button title="紧急停止" className="danger" onClick={() => act('stop')}>
        <Square fill="currentColor" />
        {!compact && '停止'}
      </button>
    </div>
  )
}
export function Pill({ run: r }: { run: Run }) {
  return (
    <span className={'pill ' + (r.paused ? 'paused' : r.stage)} role="status">
      <i />
      {r.shelving ? '暂存中' : r.paused ? '已暂停' : stageNames[r.stage]}
    </span>
  )
}
export function progress(r: Run) {
  const n = r.jobs.filter((j) => j.state === 'done').length
  return {
    complete: n,
    total: r.jobs.length,
    percent: ['approval', 'done', 'rejected'].includes(r.stage)
      ? 100
      : Math.round((100 * (n + (r.jobs.length ? 1 : 0))) / (r.jobs.length + 2)),
  }
}
export function currentProject(s: Snapshot) {
  return s.projects.find((p) => p.id === s.projectId)!
}
export const emptySpec = {
  goal: '',
  selected: [] as string[],
  mode: 'guided' as const,
  parallel: 3,
  allowFiles: true,
  budget: 0,
  calls: 12,
  dialogueRounds: 3,
  folder: '',
  useMemory: true,
  smartMemory: true,
}
export function Copy({ text, label = '复制' }: { text: string; label?: string }) {
  const [copied, set] = useState(false)
  const timer = useRef<number | undefined>(undefined)
  useEffect(() => {
    set(false)
    return () => clearTimeout(timer.current)
  }, [text])
  return (
    <button
      className="copy-button"
      onClick={async () => {
        await navigator.clipboard.writeText(text)
        clearTimeout(timer.current)
        set(true)
        timer.current = window.setTimeout(() => set(false), 1600)
      }}
    >
      {copied ? <Check /> : <CopyIcon />}
      <span aria-live="polite">{copied ? '已复制' : label}</span>
    </button>
  )
}
