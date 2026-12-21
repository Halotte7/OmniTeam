import { useState, useEffect, useRef, useLayoutEffect } from 'react'
import { Answer } from './answer'
import { Changes } from './changes'
import {
  AlertTriangle,
  Check,
  Ellipsis,
  UsersRound,
  Expand,
  CornerDownRight,
  FolderGit2,
  FolderOpen,
  FileDown,
  History,
  Trash2,
} from 'lucide-react'
import { live, type Run, type Snapshot } from '../shared'
import { WorkPlan, Elapsed } from './activity'
import { ReportDialog, SaveAnswer } from './report'
import { Usage } from './usage'
import { RunQuota } from './quota'
import { DeliveryReceipt, useDiskCheck } from './delivery'
import { act, Controls, Copy, Modal, Pill, progress, usd } from './common'
import { Meter, People } from './monitor'
import { teamActivity } from '../core/activity'
import { Transcript } from './transcript'
import { Suggestion } from './memory'
import { ContinueRun } from './recovery'
function Phase({ r }: { r: Run }) {
  const now = r.stage === 'planning' ? 0 : r.stage === 'working' || r.stage === 'negotiating' ? 1 : 2
  const completed = progress(r)
  const steps = [
    '规划',
    '协作' + (completed.total ? ' ' + completed.complete + '/' + completed.total : ''),
    r.stage === 'revising' ? '修订' : '审核',
    '交付',
  ]
  return (
    <ol className="run-phases" aria-label="协作阶段">
      {steps.map((label, i) => (
        <li key={i} className={now > i ? 'passed' : ''} aria-current={now === i ? 'step' : undefined}>
          {now > i ? <Check size={13} /> : <i />}
          {label}
        </li>
      ))}
    </ol>
  )
}

function MoreActions({
  r,
  s,
  reuse,
  forget,
}: {
  r: Run
  s: Snapshot
  reuse: () => void
  forget: () => void
}) {
  const menu = useRef<HTMLDetailsElement>(null)
  const dismiss = () => {
    if (menu.current) menu.current.open = false
  }
  useEffect(() => {
    const outside = (e: Event) => {
      if (!menu.current?.contains(e.target as Node)) dismiss()
    }
    const esc = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && menu.current?.open) {
        e.preventDefault()
        dismiss()
        menu.current?.querySelector('summary')?.focus()
      }
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('focusin', outside)
    document.addEventListener('keydown', esc)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('focusin', outside)
      document.removeEventListener('keydown', esc)
    }
  }, [])
  return (
    <details ref={menu} className="run-more">
      <summary aria-label="更多操作" title="更多操作">
        <Ellipsis />
      </summary>
      <div>
        {r.stage === 'done' && (
          <button
            className="bare"
            disabled={!!s.connecting}
            onClick={() => {
              dismiss()
              reuse()
            }}
          >
            <History />
            复用任务
          </button>
        )}
        <button
          className="bare"
          onClick={() => {
            dismiss()
            void act('reveal')
          }}
        >
          <FolderOpen />
          打开项目目录
        </button>
        <button
          className="bare"
          aria-label="查看本轮快照"
          title={r.commit || '独立工作区'}
          onClick={() => {
            dismiss()
            void act('reveal', 'history')
          }}
        >
          <FolderGit2 />
          查看本轮快照
        </button>
        <button
          className="bare remove-record"
          onClick={() => {
            dismiss()
            forget()
          }}
          disabled={!!s.connecting}
        >
          <Trash2 />
          删除本轮记录
        </button>
      </div>
    </details>
  )
}

function Result({ r, s, disk }: { r: Run; s: Snapshot; disk: ReturnType<typeof useDiskCheck> }) {
  const [raw, setRaw] = useState(false)
  const done = r.stage === 'done'
  const structured = /(^|\n)(?:#{1,6}\s|[-*+]\s|\d+[.)]\s)|\*\*|\x60|\|.*\|/.test(r.result)
  return (
    <div className="delivery">
      {done && <DeliveryReceipt r={r} disk={disk} />}
      {!done && (
        <p className="muted">
          {r.stage === 'rejected'
            ? '已拒绝写入。以下是审核时的答复。'
            : '审核稿尚未写入，请先核对文件变更。'}
        </p>
      )}
      <div className="result-tools row">
        <h3 className="fill">{done ? '团队交付' : '审核稿'}</h3>
        {structured && (
          <button className="bare" onClick={() => setRaw(!raw)} aria-pressed={raw}>
            {raw ? '阅读视图' : '查看原文'}
          </button>
        )}
        {done && <SaveAnswer runId={r.id} />}
        {done && !!r.changes.length && (
          <button className="bare" onClick={() => act('reveal')}>
            <FolderOpen />
            打开项目
          </button>
        )}
        {!done && <Copy text={r.result} label="复制审核稿" />}
      </div>
      {raw ? (
        <div className="answer wrap" dir="auto">
          {r.result}
        </div>
      ) : (
        <Answer text={r.result} copyCode={(body) => <Copy text={body} label="复制代码" />} />
      )}
      <Suggestion s={s} r={r} />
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
  onForget,
}: {
  s: Snapshot
  r: Run
  reuse: () => void
  follow: () => void
  onForget: () => void
}) {
  const [view, set] = useState(
    r.stage === 'approval' && r.changes.length
      ? '文件变更'
      : r.stage === 'done' && r.result
        ? '交付结果'
        : '交接记录',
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
    if (r.stage === 'approval' && r.changes.length) set('文件变更')
    if (r.stage === 'done' && r.result) set('交付结果')
  }, [r.stage])
  useEffect(() => {
    const link = s.focus
    if (!link || link.runId !== r.id || document.querySelector('dialog[open]')) return
    if (link.files && r.changes.length) set('文件变更')
    else if (link.event != null || link.role) {
      focus(link.role ? '@' + link.role : '')
      mark(link)
    }
  }, [s.focus?.id])
  const root = useRef<HTMLDivElement>(null)
  const [narrow, compact] = useState(false)
  const [panel, pin] = useState<boolean>()
  useLayoutEffect(() => {
    const el = root.current!
    const observer = new ResizeObserver(([entry]) => {
      if (entry.contentRect.width) compact(entry.contentRect.width < 840)
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  const running = live(r.stage)
  const finished = r.stage === 'done'
  const people = teamActivity(r)
  const side =
    !narrow && (panel ?? (running || view === '交接记录' || view === '任务分工')) && view !== '团队'
  const details = (
    <aside className="detail" aria-label="协作详情">
      <div className="row">
        <h3>本轮团队</h3>
        <div className="fill" />
        <small>{people.length} 名成员</small>
      </div>

      <People
        r={r}
        people={people}
        active={view === '交接记录' && filter.startsWith('@') ? filter.slice(1) : ''}
        select={(id) => focus('@' + id)}
      />
      <h3>资源用量</h3>
      <Meter r={r} />
      <p>
        <RunQuota s={s} r={r} />
        {r.spec.budget ? ' · API 预算 ' + usd(r.spec.budget) : ''}
      </p>
    </aside>
  )
  const tabs = [
    ...(r.result && finished ? ['交付结果'] : []),
    ...(r.changes.length ? ['文件变更'] : []),
    ...(r.result && !finished ? ['交付结果'] : []),
    '交接记录',
    ...(r.jobs.length ? ['任务分工'] : []),
    ...(r.calls || r.events.some((e) => e.route || e.charge) ? ['用量'] : []),
  ]
  const pick = (v: string) => {
    mark(undefined)
    inspect(undefined)
    if (v === '交接记录') select('')
    set(v)
  }
  return (
    <div ref={root} className={'runpage' + (side ? ' with-detail' : '')}>
      <section className="work">
        <div className="runtitle">
          <div className="row">
            <Pill run={r} />
            <small
              className="run-start"
              title={new Date(r.created).toLocaleString('zh-CN', { hour12: false })}
            >
              {new Date(r.created).toLocaleString('zh-CN', {
                month: 'numeric',
                day: 'numeric',
                hour: '2-digit',
                minute: '2-digit',
                hour12: false,
              })}
            </small>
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
            <Controls run={r} />
            {!running && (
              <>
                {!finished && (
                  <button className="bare reuse-action" disabled={!!s.connecting} onClick={reuse}>
                    <History />
                    复用任务
                  </button>
                )}
                {finished && !!r.result.trim() && (
                  <>
                    <Copy text={r.result} label="复制结果" />
                    <button className="primary follow-action" disabled={!!s.connecting} onClick={follow}>
                      <CornerDownRight />
                      继续协作
                    </button>
                  </>
                )}
                <button
                  className="bare icon export-action"
                  aria-label="导出报告"
                  title="导出报告"
                  onClick={() => open('report')}
                >
                  <FileDown />
                </button>
                <MoreActions r={r} s={s} reuse={reuse} forget={() => open('forget')} />
              </>
            )}
          </div>
          <TaskHeading goal={r.spec.goal} show={() => open('goal')} />
          {running && <Phase r={r} />}
          {r.shelving && <p>已停止派发，正在保存最后几份答复。显示「已暂存」后即可关闭。</p>}
          {r.paused && <p>暂停派发中。在途请求仍可能产生用量，恢复后继续。</p>}
          {r.error && (
            <div className="notice">
              <AlertTriangle /> {r.error}
            </div>
          )}
        </div>
        <div className="row tabs" role="group" aria-label="任务视图">
          {tabs.map((v) => (
            <button
              key={v}
              className={view === v ? 'active' : ''}
              aria-pressed={view === v}
              onClick={() => pick(v)}
            >
              {v}
              {v === '文件变更' && ' ' + r.changes.length}
            </button>
          ))}
          <button
            className={'team-tab' + (side || view === '团队' ? ' active' : '')}
            aria-label="团队详情"
            aria-pressed={side || view === '团队'}
            title={side ? '收起团队详情' : '团队详情'}
            onClick={() => {
              if (narrow || view === '团队') pick(view === '团队' ? tabs[0] : '团队')
              else pin(!side)
            }}
          >
            <UsersRound />
            <span>团队</span>
          </button>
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
              <Changes r={r} />
            </>
          )}
          {view === '团队' && details}
          {view === '交付结果' && !!r.result && <Result r={r} s={s} disk={disk} />}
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
            <button onClick={() => open('reject')}>拒绝</button>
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
      {side && details}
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
      {modal === 'reject' && (
        <Modal
          name="拒绝本轮写入？"
          close={() => {
            if (!writing) open('')
          }}
        >
          <p>本轮将结束，{r.changes.length} 个文件不会写入项目。你仍可查看审核稿和交接记录。</p>
          <div className="row end">
            <button autoFocus disabled={writing} onClick={() => open('')}>
              继续核对
            </button>
            <button
              className="danger"
              disabled={writing}
              onClick={async () => {
                setWriting(true)
                try {
                  await act('approve', { runId: r.id, accept: false })
                  open('')
                } finally {
                  setWriting(false)
                }
              }}
            >
              确认拒绝
            </button>
          </div>
        </Modal>
      )}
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
          <button
            className="danger right"
            onClick={async () => {
              await act('forget', r.id)
              onForget()
            }}
          >
            永久删除记录
          </button>
        </Modal>
      )}
    </div>
  )
}
