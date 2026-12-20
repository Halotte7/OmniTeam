import { useState, useEffect, useRef, useLayoutEffect } from 'react'
import { diffLines } from 'diff'
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  Expand,
  FileCode2,
  CornerDownRight,
  FolderGit2,
  FolderOpen,
  FileDown,
  History,
  Trash2,
} from 'lucide-react'
import { live, type Run, type Snapshot, type Change } from '../shared'
import { WorkPlan, Elapsed } from './activity'
import { ReportDialog } from './report'
import { Usage } from './usage'
import { RunQuota } from './quota'
import { DeliveryReceipt, useDiskCheck } from './delivery'
import { act, Controls, Copy, Modal, Pill, progress, usd } from './common'
import { Meter, People, Progress } from './monitor'
import { teamActivity } from '../core/activity'
import { Transcript } from './transcript'
import { Suggestion } from './memory'
import { ContinueRun } from './recovery'
function Delta({ c }: { c: Change }) {
  const [expand, toggle] = useState(true)
  const changes = diffLines(c.before ?? '', c.content, { timeout: 100, maxEditLength: 3000 })
  return (
    <div className="delta">
      <button onClick={() => toggle(!expand)}>
        {expand ? <ChevronDown /> : <ChevronRight />}
        <FileCode2 />
        {c.path}
        <small>{c.before === null ? '新增' : '修改'}</small>
      </button>
      {expand && (
        <pre>
          {changes
            ? changes.map((d, i) => (
                <span key={i} className={d.added ? 'added' : d.removed ? 'removed' : ''}>
                  {d.value
                    .split('\n')
                    .map((line, n, parts) =>
                      n === parts.length - 1 && !line
                        ? ''
                        : (d.added ? '+ ' : d.removed ? '− ' : '  ') + line + '\n',
                    )
                    .join('')}
                </span>
              ))
            : '原文\n' + c.before + '\n\n提案\n' + c.content}
        </pre>
      )}
    </div>
  )
}
function TaskHeading({ goal, show }: { goal: string; show: () => void }) {
  const heading = useRef<HTMLHeadingElement>(null)
  const [long, setLong] = useState(false)
  useLayoutEffect(() => {
    const el = heading.current!
    const measure = () => setLong(el.scrollHeight > el.clientHeight + 1)
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    measure()
    return () => observer.disconnect()
  }, [goal])
  return (
    <div className="task-heading">
      <h2 ref={heading}>{goal}</h2>
      {long && (
        <button
          className="bare icon"
          aria-label="查看完整目标"
          aria-haspopup="dialog"
          title="查看完整目标"
          onClick={show}
        >
          <Expand />
        </button>
      )}
    </div>
  )
}

export function RunPage({
  s,
  r,
  reuse,
  follow,
}: {
  s: Snapshot
  r: Run
  reuse: () => void
  follow: () => void
}) {
  const [view, set] = useState(
    r.stage === 'approval' ? '文件变更' : r.stage === 'done' ? '交付结果' : '交接记录',
  )
  const [modal, open] = useState('')
  const [filter, select] = useState('')
  const disk = useDiskCheck(r)
  const [writing, setWriting] = useState(false)
  const [target, mark] = useState<Snapshot['focus']>()
  const [receipt, inspect] = useState<{ sequence: number; event: number }>()
  const focus = (id: string) => {
    mark(undefined)
    inspect(undefined)
    select(id)
    set('交接记录')
  }
  useEffect(() => {
    if (r.stage === 'approval') set('文件变更')
    if (r.stage === 'done') set('交付结果')
  }, [r.stage])
  useEffect(() => {
    const link = s.focus
    if (!link || link.runId !== r.id || document.querySelector('dialog[open]')) return
    if (link.files) set('文件变更')
    else if (link.event != null || link.role) {
      focus(link.role ? '@' + link.role : '')
      mark(link)
    }
  }, [s.focus?.id])
  const controls = <Controls run={r} />
  return (
    <div className="runpage">
      <section className="work">
        <div className="runtitle">
          <div className="row">
            <Pill run={r} />
            <small>{new Date(r.created).toLocaleString('zh-CN', { hour12: false })}</small>
            <Elapsed
              start={r.timing ? r.timing.at - r.timing.elapsed : r.created}
              end={
                r.timing
                  ? r.timing.running
                    ? undefined
                    : r.timing.at
                  : (r.ended ?? (!live(r.stage) ? r.events.at(-1)?.at : undefined))
              }
              active={!!r.timing}
            />
            <div className="fill" />
            {controls}
            {!live(r.stage) && (
              <button className="bare" disabled={!!s.connecting} onClick={reuse}>
                <History />
                复用任务
              </button>
            )}
            {r.stage === 'done' && !!r.result.trim() && (
              <button className="primary" disabled={!!s.connecting} onClick={follow}>
                <CornerDownRight />
                继续协作
              </button>
            )}
          </div>
          <TaskHeading goal={r.spec.goal} show={() => open('goal')} />
          {r.shelving && <p>已停止派发，正在保存最后几份答复。显示「已暂存」后即可关闭。</p>}
          {r.paused && <p>暂停派发中。在途请求仍可能产生用量，恢复后继续。</p>}
          {r.error && (
            <div className="notice">
              <AlertTriangle /> {r.error}
            </div>
          )}
        </div>
        <div className="row tabs">
          {['交接记录', '任务分工', '文件变更', '交付结果', '用量'].map((v) => (
            <button
              key={v}
              className={view === v ? 'active' : ''}
              aria-pressed={view === v}
              onClick={() => {
                mark(undefined)
                inspect(undefined)
                if (v === '交接记录') select('')
                set(v)
              }}
            >
              {v}
              {v === '文件变更' && ' ' + r.changes.length}
            </button>
          ))}
        </div>
        <div className="runbody" key={view}>
          {view === '交接记录' && (
            <Transcript
              key={filter}
              r={r}
              filter={filter}
              select={focus}
              target={target}
              link={(event) => {
                select('')
                mark({ id: 'linked-' + event, runId: r.id, event })
              }}
              receipt={(sequence, event) => {
                inspect({ sequence, event })
                set('用量')
              }}
            />
          )}
          {view === '任务分工' && <WorkPlan r={r} select={focus} />}
          {view === '文件变更' && (
            <>
              <DeliveryReceipt r={r} disk={disk} />
              {!r.changes.length && <p>暂无合并后的变更。</p>}
              {r.changes.map((c) => (
                <Delta key={c.path} c={c} />
              ))}
            </>
          )}
          {view === '交付结果' &&
            (r.result ? (
              <div className="delivery">
                {r.stage === 'done' && <DeliveryReceipt r={r} disk={disk} />}
                {r.stage === 'approval' && <p className="muted">审核稿尚未写入。请先核对文件变更。</p>}
                {r.stage === 'rejected' && <p className="muted">已拒绝本轮写入。以下为审核时的答复。</p>}
                <h3>审核结论</h3>
                <p>{r.result}</p>
                <Copy text={r.result} label="复制结果" />
                <Suggestion s={s} r={r} />
                {r.stage === 'done' && (
                  <button className="right" onClick={() => act('reveal')}>
                    <FolderOpen />
                    打开项目
                  </button>
                )}
              </div>
            ) : (
              <p>审核通过后，最终答复会显示在这里。</p>
            ))}
          {view === '用量' && (
            <Usage
              r={r}
              s={s}
              highlight={receipt}
              open={(event) => {
                if (receipt?.event !== event) select('')
                mark({ id: 'receipt-' + event, runId: r.id, event })
                inspect(undefined)
                set('交接记录')
              }}
            />
          )}
        </div>
        {r.recovery && <ContinueRun s={s} r={r} />}
        {r.stage === 'approval' && (
          <div className="approval row">
            <div className="fill">
              <strong>等待你的批准</strong>
              <small>{r.changes.length} 个文件尚未写入</small>
            </div>
            <button onClick={() => act('approve', { runId: r.id, accept: false })}>拒绝</button>
            <button
              className="primary"
              disabled={disk.busy && view === '文件变更'}
              onClick={async () => {
                if (view !== '文件变更') return set('文件变更')
                if (await disk.refresh()) open('approve')
                else document.querySelector('.receipt')?.scrollIntoView({ block: 'nearest' })
              }}
            >
              {view === '文件变更' ? '批准写入' : '查看差异'}
            </button>
          </div>
        )}
      </section>
      <aside className="detail">
        <div className="row">
          <h3>本轮团队</h3>
          <div className="fill" />
          <small>
            {progress(r).complete} / {r.jobs.length} 子任务
          </small>
        </div>
        <Progress r={r} />
        <People
          r={r}
          people={teamActivity(r)}
          active={view === '交接记录' && filter.startsWith('@') ? filter.slice(1) : ''}
          select={(id) => focus('@' + id)}
        />
        <h3>资源用量</h3>
        <Meter r={r} />
        <p>
          <RunQuota s={s} r={r} /> ·{' '}
          {r.spec.budget ? 'API 预算 ' + usd(r.spec.budget) : '未启用 API 预算'}
        </p>
        <div className="row archive-tools">
          <button
            className="bare"
            aria-label="查看本轮快照"
            title="打开本轮文件快照"
            onClick={() => act('reveal', 'history')}
          >
            <FolderGit2 />
            查看快照
          </button>
          <small>{r.commit ? r.commit.slice(0, 8) : '独立工作区'}</small>
          <div className="fill" />
          {!live(r.stage) && (
            <button
              className="bare icon"
              title="删除本轮记录"
              aria-label="删除本轮记录"
              onClick={() => open('forget')}
            >
              <Trash2 />
            </button>
          )}
        </div>
        {!live(r.stage) && (
          <button className="full" onClick={() => open('report')}>
            <FileDown />
            导出报告
          </button>
        )}
      </aside>
      {modal === 'goal' && (
        <Modal name="完整任务目标" close={() => open('')}>
          <p className="full-goal">{r.spec.goal}</p>
          <div className="row end">
            <Copy text={r.spec.goal} label="复制目标" />
            <button className="primary" onClick={() => open('')}>
              完成
            </button>
          </div>
        </Modal>
      )}
      {modal === 'report' && <ReportDialog r={r} close={() => open('')} />}
      {modal === 'approve' && (
        <Modal
          name="确认写入项目"
          close={() => {
            if (!writing) open('')
          }}
        >
          <p>将下列审核后的文本写入项目。不会执行文件中的命令。请先核对差异，特别是代码和配置。</p>
          {r.changes.map((c) => (
            <p key={c.path}>
              {c.before !== null ? '覆盖' : '新增'}　{c.path}
            </p>
          ))}
          <div className="row end">
            <button disabled={writing} onClick={() => open('')}>
              取消
            </button>
            <button
              className="primary"
              disabled={writing}
              onClick={async () => {
                setWriting(true)
                try {
                  await act('approve', { runId: r.id, accept: true })
                } catch (e) {
                  // Surface disk conflicts next to the affected path. A toast would
                  // outlive a subsequent successful retry and obscure the receipt.
                  if (await disk.refresh()) throw e
                  document.querySelector('.receipt')?.scrollIntoView({ block: 'nearest' })
                } finally {
                  setWriting(false)
                  open('')
                }
              }}
            >
              确认写入
            </button>
          </div>
        </Modal>
      )}
      {modal === 'forget' && (
        <Modal name="删除本轮记录？" close={() => open('')}>
          <p>本轮消息、提案、私有 Git 快照将永久删除。项目文件、已保存记忆和已导出的报告不受影响。</p>
          <button className="danger right" onClick={() => act('forget', r.id)}>
            永久删除记录
          </button>
        </Modal>
      )}
    </div>
  )
}
