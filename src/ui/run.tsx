import { useState, useEffect, useRef, useLayoutEffect } from 'react'
import { diffLines } from 'diff'
import {
  AlertTriangle,
  ArrowRight,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  ExternalLink,
  Expand,
  FileCode2,
  CornerDownRight,
  FolderGit2,
  FolderOpen,
  FileDown,
  GripVertical,
  History,
  Minus,
  Plus,
  Trash2,
  X,
} from 'lucide-react'
import { live, stageNames, type Run, type Snapshot, type Change } from '../shared'
import { WorkPlan, Elapsed, stateName } from './activity'
import { ReportDialog } from './report'
import { Usage } from './usage'
import { RunQuota } from './quota'
import { DeliveryReceipt, useDiskCheck } from './delivery'
import { totals } from '../core/router'
import { act, Avatar, Controls, Copy, formatTime, member, Modal, Pill, progress, usd } from './common'
const count = (n: number) => n.toLocaleString('en-US')
function members(r: Run) {
  const done = r.events.filter((e) => e.charge?.sequence).map((e) => e.charge!.sequence)
  const pending = live(r.stage)
    ? r.events.filter((e) => e.route && !done.includes(e.route.sequence))
    : []
  type Activity = {
    id: string
    job?: string
    desc: string
    state: keyof typeof stateName
    model?: string
  }
  const result: Activity[] = [
    {
      id: 'leader',
      desc: r.stage === 'revising' ? '修订提案' : '任务规划',
      state:
        r.stage === 'planning' || r.stage === 'revising'
          ? 'running'
          : r.jobs.length
            ? 'done'
            : 'stopped',
    },
    ...r.jobs.map((j) => ({ id: j.role, job: j.id, desc: j.task, model: j.model, state: j.state })),
    {
      id: 'reviewer',
      desc: '交叉审核',
      state:
        r.stage === 'reviewing'
          ? 'running'
          : r.result || ['done', 'approval', 'rejected'].includes(r.stage)
            ? 'done'
            : 'queued',
    },
  ]
  for (const e of pending) {
    if (!result.some((w) => w.id === e.to && w.job === e.job))
      result.splice(-1, 0, {
        id: e.to,
        job: e.job,
        desc: e.job ? '回答同事问题' : '提案协商',
        state: 'running',
        model: e.route!.model,
      })
  }
  return result.map((w) => {
    const last = r.events.findLast((e) => e.to === w.id && e.kind === 'route' && e.job === w.job)
    const model = last?.route?.model || w.model || last?.text.split(' · ').at(-1)
    const name =
      member(r, w.id) + (w.job && result.filter((a) => a.id === w.id).length > 1 ? ' · ' + w.job : '')
    const busy = pending.some((e) => e.to === w.id && w.job === e.job)
    const state = busy
      ? 'running'
      : !live(r.stage) && w.state !== 'done' && w.state !== 'failed'
        ? 'stopped'
        : w.state
    return { ...w, model, name, state }
  })
}
function Meter({ r }: { r: Run }) {
  const t = totals(r)
  return (
    <div className="meter">
      <div>
        <small>Token{t.unknown ? (t.reported ? ' · 部分未知' : ' · 未知') : ''}</small>
        <b>{t.reported ? count(t.input + t.output) : '—'}</b>
      </div>
      <div>
        <small>API 实际费用</small>
        <b>{!t.api ? '未调用' : t.actual == null ? '未知' : usd(t.actual)}</b>
      </div>
      <div>
        <small>订阅调用</small>
        <b>{t.subscription} 次</b>
      </div>
    </div>
  )
}
function Progress({ r }: { r: Run }) {
  const p = progress(r)
  return (
    <div
      className="track"
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={p.percent}
      title="按规划、任务与审核完成数计算"
    >
      <i style={{ width: p.percent + '%' }} />
    </div>
  )
}
export function Monitor({ s }: { s: Snapshot }) {
  const r = s.run,
    last = r?.events.findLast((e) => e.kind === 'message' || e.kind === 'issue')
  const summary = r ? (r.paused ? '已暂停' : stageNames[r.stage]) : '等待任务'
  return (
    <div className={'monitor ' + (s.small ? 'mini' : '')}>
      <div className="row monitor-head">
        <GripVertical />
        <button className="bare mark" title="打开主窗口" onClick={() => act('main')}>
          <img src="./icon.png" width={24} />
          {s.small ? summary : 'OmniTeam'}
        </button>
        <div className="fill" />
        {s.small && r && <Controls compact run={r} />}
        {!s.small && (
          <>
            <button
              className="bare icon"
              title="缩小"
              disabled={s.scale <= 0.85}
              onClick={() => act('zoom', Math.max(0.85, s.scale - 0.1))}
            >
              <Minus />
            </button>
            <button
              className="bare icon"
              title="放大"
              disabled={s.scale >= 1.3}
              onClick={() => act('zoom', Math.min(1.3, s.scale + 0.1))}
            >
              <Plus />
            </button>
          </>
        )}
        <button className="bare icon" title={s.small ? '展开' : '折叠'} onClick={() => act('small')}>
          {s.small ? <ChevronDown /> : <ChevronUp />}
        </button>
        <button className="bare icon" title="关闭挂件" onClick={() => act('widget')}>
          <X />
        </button>
      </div>
      {!s.small &&
        (r ? (
          <>
            <div className="monitor-goal">
              <div className="row">
                <Pill run={r} />
                <small>
                  {r.jobs.length
                    ? progress(r).complete + ' / ' + r.jobs.length + ' 个子任务'
                    : '尚未分配'}
                </small>
              </div>
              <strong title={r.spec.goal}>{r.spec.goal}</strong>
              <Progress r={r} />
            </div>
            <div className="monitor-people">
              {members(r).map((m, i) => (
                <div className="row" key={i}>
                  <Avatar id={m.id} size={26} />
                  <div className="fill">
                    <b>{m.name}</b>
                    <small>{m.model || m.desc}</small>
                  </div>
                  <span className={m.state}>{stateName[m.state]}</span>
                </div>
              ))}
            </div>
            <div className="last">
              {last ? (
                <>
                  <small>
                    {member(r, last.from)} → {member(r, last.to)}
                  </small>
                  <span title={last.text}>{last.text}</span>
                </>
              ) : (
                <small>等待第一条团队消息</small>
              )}
            </div>
            <Meter r={r} />
            <div className="row monitor-foot">
              <small>
                <RunQuota s={s} r={r} compact />
              </small>
              <div className="fill" />
              <Controls run={r} compact />
              <button className="primary" onClick={() => act('main')}>
                {r.stage === 'approval' ? '去审批' : '查看'}
                <ExternalLink />
              </button>
            </div>
          </>
        ) : (
          <div className="monitor-idle">
            <img src="./icon.png" width="48" />
            <h2>等待团队任务</h2>
            <p>启动任务后，进度、用量和消息将显示在这里。</p>
            <button onClick={() => act('main')}>打开工作台</button>
          </div>
        ))}
    </div>
  )
}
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
function Transcript({ r, filter, select }: { r: Run; filter: string; select: (id: string) => void }) {
  const [all, set] = useState(false)
  const list = r.events.filter(
    (e) =>
      (!filter || e.job === filter) &&
      (all || e.kind === 'message' || e.kind === 'issue' || e.kind === 'status'),
  )
  return (
    <div className="transcript">
      <div className="row filters">
        {r.jobs.length > 0 && (
          <select aria-label="按子任务筛选" value={filter} onChange={(e) => select(e.target.value)}>
            <option value="">全部交接</option>
            {r.jobs.map((j) => (
              <option key={j.id} value={j.id}>
                {j.id} · {member(r, j.role)}
              </option>
            ))}
          </select>
        )}
        <div className="fill" />
        <label className="row">
          <input type="checkbox" checked={all} onChange={() => set(!all)} />
          显示路由和调用回执
        </label>
      </div>
      {list.map((e, i) => (
        <div className={'event ' + e.kind} key={i}>
          <Avatar id={e.from} size={30} />
          <div className="fill">
            <div className="row">
              <strong>{member(r, e.from)}</strong>
              <ArrowRight size={13} />
              <span>{member(r, e.to)}</span>
              {e.job && <span className="job-id">{e.job}</span>}
              <time>{formatTime(e.at)}</time>
            </div>
            <p>
              {e.text}
              {e.charge &&
                ' · ' +
                  (e.charge.ms / 1000).toFixed(1) +
                  's · ' +
                  (e.charge.input ?? '?') +
                  ' 输入 / ' +
                  (e.charge.output ?? '?') +
                  ' 输出'}
            </p>
          </div>
        </div>
      ))}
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
  const focus = (id: string) => {
    select(id)
    set('交接记录')
  }
  const [saved, setSaved] = useState(false)
  useEffect(() => {
    if (r.stage === 'approval') set('文件变更')
    if (r.stage === 'done') set('交付结果')
  }, [r.stage])
  const controls = <Controls run={r} />
  return (
    <div className="runpage">
      <section className="work">
        <div className="runtitle">
          <div className="row">
            <Pill run={r} />
            <small>{new Date(r.created).toLocaleString('zh-CN', { hour12: false })}</small>
            <Elapsed
              start={r.created}
              end={r.ended ?? (!live(r.stage) ? r.events.at(-1)?.at : undefined)}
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
          {view === '交接记录' && <Transcript r={r} filter={filter} select={select} />}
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
                {r.memory && (
                  <>
                    <h3>项目记忆建议</h3>
                    <p>{r.memory}</p>
                    <button
                      disabled={saved || r.stage !== 'done'}
                      onClick={async () => {
                        const s = await window.omni.state(),
                          p = s.projects.find((p) => p.id === r.projectId)!
                        await act('memory', [p.memory, r.memory].filter(Boolean).join('\n'))
                        setSaved(true)
                      }}
                    >
                      {saved ? '已保存' : '加入项目记忆'}
                    </button>
                  </>
                )}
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
          {view === '用量' && <Usage r={r} s={s} />}
        </div>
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
        <div className="teammates">
          {members(r).map((m, i) => (
            <button
              className="person"
              key={i}
              title={m.desc}
              disabled={!m.job}
              onClick={() => m.job && focus(m.job)}
            >
              <Avatar id={m.id} />
              <div className="fill">
                <strong>{m.name}</strong>
                <small title={m.desc}>{m.desc}</small>
                {m.model && <small>{m.model}</small>}
              </div>
              <span className={m.state}>{stateName[m.state]}</span>
            </button>
          ))}
        </div>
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
