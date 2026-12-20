import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  ArrowRight,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Eye,
  EyeOff,
  GripVertical,
  Route,
  MessageSquareText,
  Minus,
  Plus,
  UsersRound,
  X,
} from 'lucide-react'
import { callLimit, exchanges, stageNames, type Message, type Run, type Snapshot } from '../shared'
import { totals } from '../core/router'
import {
  allTracks,
  exchangesFor,
  handoffs,
  relatedMessage,
  reviewTrack,
  stateName,
  teamActivity,
  type MemberActivity,
} from '../core/activity'
import { Elapsed } from './activity'
import {
  act,
  Avatar,
  Controls,
  conciseModel,
  formatTime,
  member,
  Pill,
  progress,
  usd,
  incoming,
} from './common'
import { RunQuota } from './quota'

const count = (n: number) => n.toLocaleString('en-US')
export function Meter({ r, compact = false }: { r: Run; compact?: boolean }) {
  const t = totals(r)
  if (compact) {
    const tokens = t.reported ? count(t.input + t.output) + (t.unknown ? '+' : '') : '未知'
    const cost = !t.api ? '未调用' : t.actual == null ? '未知' : usd(t.actual)
    return (
      <div className="meter compact">
        <span
          title={t.unknown ? '仅统计已返回的 Token，另有调用未报告完整用量' : '输入与输出 Token 合计'}
        >
          Token <b>{tokens}</b>
        </span>
        <span title={'API 实际费用 · ' + cost}>
          API <b>{cost}</b>
        </span>
        <span title="订阅调用，不计入 API 费用">
          订阅 <b>{t.subscription} 次</b>
        </span>
      </div>
    )
  }
  return (
    <div className="meter">
      <div title="只汇总已返回的输入与输出用量">
        <small>Token{t.unknown ? (t.reported ? ' · 部分' : ' · 未知') : ''}</small>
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

export function Progress({ r }: { r: Run }) {
  const p = progress(r)
  return (
    <div
      className={'track ' + r.stage}
      role="progressbar"
      aria-label="任务进度"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={p.percent}
      title="按规划、任务与审核完成数计算"
    >
      <i style={{ width: p.percent + '%' }} />
    </div>
  )
}

function RetryIn({ at }: { at: number }) {
  const [now, tick] = useState(Date.now)
  useEffect(() => {
    const timer = setInterval(() => tick(Date.now()), 500)
    return () => clearInterval(timer)
  }, [])
  return <time title="服务商建议的等待时间">{Math.max(0, Math.ceil((at - now) / 1000))} 秒</time>
}
export function People({
  r,
  people,
  select,
  active,
  compact,
  concealed,
}: {
  r: Run
  people: MemberActivity[]
  select: (role: string) => void
  active?: string
  compact?: boolean
  concealed?: boolean
}) {
  return (
    <div className={compact ? 'monitor-people' : 'teammates'} aria-label="团队工作状态">
      {people.map((m) => {
        const name = member(r, m.id)
        const state = m.parked || stateName[m.state]
        const description = concealed ? m.operation : m.description
        const title = [
          name,
          m.operation,
          m.receivedBytes ? incoming(m.receivedBytes) + ' · 本地响应正文，Token 以回执为准' : '',
          description === m.operation ? '' : description,
          m.model,
          m.tokens != null ? count(m.tokens) + ' Token' + (m.partial ? '（部分）' : '') : '',
          m.messages + ' 条消息',
        ]
          .filter(Boolean)
          .join('\n')
        return (
          <button
            type="button"
            className={'person ' + m.state + (active === m.id ? ' selected' : '')}
            key={m.id}
            aria-label={'查看 ' + name + ' 的往来消息'}
            title={title}
            disabled={concealed}
            onClick={() => select(m.id)}
          >
            <Avatar id={m.id} size={compact ? 25 : 32} />
            <div className="fill">
              <div className="person-line">
                <strong>{name}</strong>
                {compact && m.model && <small>{conciseModel(m.model)}</small>}
              </div>
              <small>{compact && !concealed && m.focus ? m.focus : description}</small>
              {!compact && m.model && <small className="role-model">{conciseModel(m.model)}</small>}
            </div>
            <span className={'person-state ' + m.state}>
              <span>
                {m.receivedBytes
                  ? incoming(m.receivedBytes)
                  : m.inFlight > 1 || (m.inFlight && m.operation !== '处理任务') || m.state === 'delayed'
                    ? m.operation
                    : state}
              </span>
              {m.since != null && <Elapsed start={m.since} short />}
              {m.retryAt != null && <RetryIn at={m.retryAt} />}
              {!compact && m.since == null && !m.retryAt && m.tokens != null && (
                <small>
                  {count(m.tokens)}
                  {m.partial && '+'} Token
                </small>
              )}
            </span>
          </button>
        )
      })}
    </div>
  )
}

function Node({ r, id }: { r: Run; id: string }) {
  const peers = id.split(',')
  return (
    <span className="flow-node" title={member(r, id)}>
      <Avatar id={peers[0]} size={22} />
      <strong>{member(r, peers[0])}</strong>
      {peers.length > 1 && <small>+{peers.length - 1}</small>}
    </span>
  )
}

function edgeLabel(r: Run, e: Message) {
  if (e.unavailable) return '未答复'
  if (e.exchange === 'handoff' && e.to === e.from) {
    const next = r.jobs.filter((j) => j.deps.includes(e.job!))
    if (e.job && next.length === 1 && e.job.length < 4 && next[0].id.length < 4)
      return e.job + ' → ' + next[0].id
    return '接续任务'
  }
  const prior = relatedMessage(r, e)
  const action =
    e.exchange === 'question' && prior
      ? prior.e.exchange === 'question'
        ? prior.e.from === e.from
          ? '改询'
          : '转询'
        : '追问'
      : e.exchange
        ? exchanges[e.exchange]
        : '消息'
  return e.round ? '第' + e.round + '轮 · ' + action : action
}

function Relay({ r, e, follow }: { r: Run; e: Message; follow: () => void }) {
  const label = edgeLabel(r, e)
  const recipients = e.to
    .split(',')
    .sort((a, b) => +(a === e.from) - +(b === e.from))
    .join(',')
  return (
    <button
      className={'last relay ' + e.exchange}
      onClick={follow}
      aria-label={'追踪交接，' + member(r, e.from) + ' 到 ' + member(r, e.to) + '，' + label}
      title={member(r, e.from) + ' → ' + member(r, e.to) + ' · ' + formatTime(e.at) + '\n' + e.text}
    >
      <span className="flow">
        <Node r={r} id={e.from} />
        <span className="flow-arrow">
          <span>{label}</span>
          <svg viewBox="0 0 80 10" preserveAspectRatio="none" aria-hidden="true">
            <path d="M2 5 H77 M71 1 L78 5 L71 9" fill="none" stroke="currentColor" strokeWidth="1.4" />
            <circle cx="3" cy="5" r="2.5" fill="currentColor" />
          </svg>
        </span>
        <Node r={r} id={recipients} />
      </span>
      <span className="snippet">{e.text}</span>
    </button>
  )
}

function JobTrace({ r, id, open }: { r: Run; id: string; open: (index: number) => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const list = handoffs(r, id)
  const job = r.jobs.find((j) => j.id === id)
  const following = useRef(true)
  useLayoutEffect(() => {
    const el = ref.current
    if (el && following.current) el.scrollTop = el.scrollHeight
  }, [list.length])
  const countOf = (exchange: Message['exchange']) =>
    list.filter(({ e }) => e.exchange === exchange).length
  const title =
    id === allTracks
      ? r.jobs.length +
        ' 项分工 · ' +
        countOf('question') +
        ' 次提问 · ' +
        countOf('answer') +
        ' 次答复 · ' +
        countOf('handoff') +
        ' 次交付'
      : id === reviewTrack
        ? '交付审核与修订'
        : job?.task
  if (!title) return null
  return (
    <>
      <p className="trace-job" title={title}>
        {title}
      </p>
      <div
        className="task-trace"
        ref={ref}
        onScroll={(e) => {
          const el = e.currentTarget
          following.current = el.scrollTop + el.clientHeight >= el.scrollHeight - 18
        }}
      >
        {list.map(({ e, index }) => (
          <button
            className={'trace-step ' + (e.exchange ?? 'issue')}
            key={index}
            title={e.text + '\n在主窗口定位这条消息'}
            onClick={() => open(index)}
          >
            <Avatar id={e.from} size={22} />
            <span>
              <span className="row">
                <b>{member(r, e.from)}</b>
                <ArrowRight size={13} />
                <b>{member(r, e.to)}</b>
                <small>{edgeLabel(r, e)}</small>
              </span>
              <span className="trace-text">{e.text}</span>
            </span>
          </button>
        ))}
        {!list.length && <small className="quiet">尚未收到派工</small>}
      </div>
    </>
  )
}

function PanelBody({ r, s }: { r: Run; s: Snapshot }) {
  const [channel, setChannel] = useState<'people' | 'messages' | 'trace'>('people')
  const [filter, choose] = useState('')
  const [job, follow] = useState('')
  const people = teamActivity(r)
  const active = people.filter((m) => m.inFlight)
  const priority = (m: MemberActivity) =>
    m.inFlight ? 0 : m.state === 'waiting' || m.state === 'delayed' ? 1 : m.state === 'queued' ? 2 : 3
  const ordered = people.toSorted((a, b) => priority(a) - priority(b))
  const view = s.concealed ? 'people' : channel
  const focus = (person = '') => {
    choose(person)
    setChannel('messages')
  }
  const items = exchangesFor(r, view === 'messages' ? filter : '')
  const last = r.events.findLast((e) => e.kind === 'message' || e.unavailable)
  const hasReview = handoffs(r, reviewTrack).length > 0
  const atReview = last && !last.job && hasReview
  const current = job || allTracks
  const trace = (id?: string) => {
    if (!id) return focus()
    follow(id)
    setChannel('trace')
  }
  const issue = ['failed', 'interrupted', 'stopped', 'shelved'].includes(r.stage)
  const open = (event?: number) =>
    act('locate', {
      runId: r.id,
      event,
      role: view === 'messages' && filter ? filter : undefined,
      files: event == null && r.stage === 'approval' ? true : undefined,
    })
  return (
    <>
      <div className="monitor-goal">
        <div className="row">
          <Pill run={r} />
          <strong title={s.concealed ? '' : r.spec.goal}>
            {s.concealed ? '已隐藏任务内容' : r.spec.goal}
          </strong>
          <small>{r.jobs.length ? progress(r).complete + ' / ' + r.jobs.length : '—'}</small>
        </div>
        <Progress r={r} />
      </div>
      <div className="monitor-tabs row">
        <button className="bare" aria-pressed={view === 'people'} onClick={() => setChannel('people')}>
          <UsersRound />
          协作 {people.length}
        </button>
        {!s.concealed && (
          <>
            <button
              className="bare"
              aria-pressed={view === 'trace'}
              disabled={!r.jobs.length}
              onClick={() => trace(current)}
            >
              <Route />
              交接
            </button>
            <button className="bare" aria-pressed={view === 'messages'} onClick={() => focus()}>
              <MessageSquareText />
              消息 {items.length}
            </button>
          </>
        )}
        <div className="fill" />
        {view === 'people' ? (
          <small>
            {active.length ? active.length + ' 人执行中' : r.calls + ' / ' + callLimit(r) + ' 次'}
          </small>
        ) : view === 'trace' ? (
          <select aria-label="按任务查看交接" value={current} onChange={(e) => follow(e.target.value)}>
            <option value={allTracks}>全部交接</option>
            {hasReview && <option value={reviewTrack}>审核与修订</option>}
            {r.jobs.map((j) => (
              <option key={j.id} value={j.id}>
                {j.id} · {member(r, j.role)}
              </option>
            ))}
          </select>
        ) : (
          <select aria-label="按成员筛选消息" value={filter} onChange={(e) => choose(e.target.value)}>
            <option value="">所有成员</option>
            {people.map((m) => (
              <option key={m.id} value={m.id}>
                {member(r, m.id)}
              </option>
            ))}
          </select>
        )}
      </div>
      {view === 'people' ? (
        <>
          {!s.concealed &&
            (last ? (
              <Relay r={r} e={last} follow={() => trace(atReview ? reviewTrack : last.job)} />
            ) : (
              !issue && <small className="quiet">等待第一条团队消息</small>
            ))}
          <People r={r} people={ordered} compact select={focus} concealed={s.concealed} />
        </>
      ) : view === 'trace' ? (
        <JobTrace key={current} r={r} id={current} open={open} />
      ) : (
        <div className="panel-thread" key={filter}>
          {!items.length && <small className="quiet">暂时没有往来消息</small>}
          {items
            .slice()
            .reverse()
            .map(({ e, index }) => (
              <div className="panel-entry" key={index}>
                <div className="row">
                  <b>{member(r, e.from)}</b>
                  <ArrowRight size={12} />
                  <b>{member(r, e.to)}</b>
                  <div className="fill" />
                  <small>{edgeLabel(r, e)}</small>
                  <time>{formatTime(e.at)}</time>
                </div>
                <button title="在主窗口定位这条消息" onClick={() => open(index)}>
                  {e.text}
                  <ExternalLink />
                </button>
              </div>
            ))}
        </div>
      )}
      <Meter r={r} compact />
      <div className="row monitor-foot">
        <small>
          <RunQuota s={s} r={r} compact />
        </small>
        <div className="fill" />
        <Controls run={r} compact />
        <button className="primary" onClick={() => open()}>
          {r.stage === 'approval' ? '去审批' : issue ? '看进度' : '查看'} <ExternalLink />
        </button>
      </div>
    </>
  )
}

function MiniRelay({ r, concealed }: { r: Run; concealed?: boolean }) {
  const edge = r.events.findLast((e) => e.kind === 'message' || e.unavailable)
  // Even when folded the host strips all message content before rendering.
  // Preserve job progress when the user concealed team details.
  if (
    concealed ||
    !edge?.exchange ||
    edge.to.includes(',') ||
    edge.to === edge.from ||
    !['question', 'answer', 'handoff', 'revision', 'feedback'].includes(edge.exchange)
  )
    return r.jobs.length ? (
      <small>
        {progress(r).complete}/{r.jobs.length}
      </small>
    ) : null
  const label = member(r, edge.from) + ' → ' + member(r, edge.to) + ' · ' + edgeLabel(r, edge)
  return (
    <span className="mini-relay" title={label} role="img" aria-label={label}>
      <Avatar id={edge.from} size={18} />
      <ArrowRight size={12} aria-hidden="true" />
      <Avatar id={edge.to} size={18} />
    </span>
  )
}
export function Monitor({ s }: { s: Snapshot }) {
  const r = s.run
  const summary = r ? (r.shelving ? '暂存中' : r.paused ? '已暂停' : stageNames[r.stage]) : '等待任务'
  const conceal = s.concealed ? '显示正文' : '隐藏正文'
  return (
    <div className={'monitor ' + (s.small ? 'mini' : '')}>
      <div className="row monitor-head">
        <GripVertical />
        <button
          className="bare mark"
          title="打开主窗口"
          onClick={() => (r ? act('locate', { runId: r.id }) : act('main'))}
        >
          <img src="./icon.png" width={22} alt="" />
          {s.small ? summary : 'OmniTeam'}
        </button>
        <div className="fill" />
        {s.small ? (
          r && (
            <>
              <MiniRelay r={r} concealed={s.concealed} />
              <Controls compact run={r} />
            </>
          )
        ) : (
          <>
            <button
              className="bare icon"
              title={conceal}
              aria-label={conceal}
              aria-pressed={!!s.concealed}
              onClick={() => act('conceal', !s.concealed)}
            >
              {s.concealed ? <EyeOff /> : <Eye />}
            </button>
            <button
              className="bare icon"
              title="缩小"
              disabled={s.scale <= 0.85}
              onClick={() => act('zoom', Math.max(0.85, Math.round((s.scale - 0.1) * 100) / 100))}
            >
              <Minus />
            </button>
            <button
              className="bare icon"
              title="放大"
              disabled={s.scale >= 1.3}
              onClick={() => act('zoom', Math.min(1.3, Math.round((s.scale + 0.1) * 100) / 100))}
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
      {s.small && r && <Progress r={r} />}
      {!s.small &&
        (r ? (
          <PanelBody s={s} r={r} key={r.id} />
        ) : (
          <div className="monitor-idle">
            <img src="./icon.png" width="39" alt="" />
            <h2>等待团队任务</h2>
            <p>启动后可查看分工、讨论和交接。</p>
            <button onClick={() => act('main')}>打开工作台</button>
          </div>
        ))}
    </div>
  )
}
