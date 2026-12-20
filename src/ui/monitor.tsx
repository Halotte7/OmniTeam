import { useEffect, useState } from 'react'
import {
  ArrowRight,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Eye,
  EyeOff,
  GripVertical,
  MessageSquareText,
  Minus,
  Plus,
  UsersRound,
  X,
} from 'lucide-react'
import { callLimit, exchanges, stageNames, type Run, type Snapshot } from '../shared'
import { totals } from '../core/router'
import { exchangesFor, stateName, teamActivity, type MemberActivity } from '../core/activity'
import { Elapsed } from './activity'
import { act, Avatar, Controls, conciseModel, formatTime, member, Pill, progress, usd } from './common'
import { RunQuota } from './quota'

const count = (n: number) => n.toLocaleString('en-US')
export function Meter({ r }: { r: Run }) {
  const t = totals(r)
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
        const state = stateName[m.state]
        const description = concealed ? m.operation : m.description
        const title = [
          name,
          m.operation,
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
            <Avatar id={m.id} size={compact ? 28 : 32} />
            <div className="fill">
              <div className="person-line">
                <strong>{name}</strong>
                {compact && m.model && <small>{conciseModel(m.model)}</small>}
              </div>
              <small>{description}</small>
              {!compact && m.model && <small className="role-model">{conciseModel(m.model)}</small>}
            </div>
            <span className={'person-state ' + m.state}>
              <span>
                {m.inFlight > 1 || (m.inFlight && m.operation !== '处理任务') || m.state === 'delayed'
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

function PanelBody({ r, s }: { r: Run; s: Snapshot }) {
  const [channel, setChannel] = useState<'people' | 'messages'>('people')
  const [filter, choose] = useState('')
  const people = teamActivity(r)
  const active = people.filter((m) => m.inFlight)
  const ordered = [...people].sort((a, b) => Number(!!b.inFlight) - Number(!!a.inFlight))
  const showPeople = s.concealed || channel === 'people'
  const focus = (person = '') => {
    choose(person)
    setChannel('messages')
  }
  const items = exchangesFor(r, showPeople ? '' : filter)
  const last = items.at(-1)
  const issue = ['failed', 'interrupted', 'stopped'].includes(r.stage)
  const open = (event?: number) =>
    act('locate', {
      runId: r.id,
      event,
      role: !showPeople && filter ? filter : undefined,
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
        <button className="bare" aria-pressed={!!showPeople} onClick={() => setChannel('people')}>
          <UsersRound />
          成员 {people.length}
        </button>
        {!s.concealed && (
          <button className="bare" aria-pressed={!showPeople} onClick={() => focus()}>
            <MessageSquareText />
            消息 {exchangesFor(r).length}
          </button>
        )}
        <div className="fill" />
        {showPeople ? (
          <small>
            {active.length ? active.length + ' 人执行中' : r.calls + ' / ' + callLimit(r) + ' 次调用'}
          </small>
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
      {showPeople ? (
        <>
          <People r={r} people={ordered} compact select={focus} concealed={s.concealed} />
          {!s.concealed &&
            (issue ? (
              <button className="last interrupted" onClick={() => open()}>
                <small>
                  查看任务状态 <ExternalLink />
                </small>
                <span>
                  {r.events.findLast((e) => e.kind === 'issue' && e.to === 'user')?.text ||
                    stageNames[r.stage]}
                </span>
              </button>
            ) : last ? (
              <button className="last" title="查看全部消息" onClick={() => focus()}>
                <small>
                  <span className="fill last-who">
                    {member(r, last.e.from)} → {member(r, last.e.to)}
                  </span>
                  {formatTime(last.e.at)}
                </small>
                <span>{last.e.text}</span>
              </button>
            ) : (
              <small className="quiet" role="status">
                等待第一条团队消息
              </small>
            ))}
        </>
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
                  <small>{e.exchange && exchanges[e.exchange]}</small>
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
      <Meter r={r} />
      <div className="row monitor-foot">
        <small>
          <RunQuota s={s} r={r} compact />
        </small>
        <div className="fill" />
        <Controls run={r} compact />
        <button className="primary" onClick={() => open()}>
          {r.stage === 'approval' ? '去审批' : '查看'} <ExternalLink />
        </button>
      </div>
    </>
  )
}

export function Monitor({ s }: { s: Snapshot }) {
  const r = s.run
  const summary = r ? (r.paused ? '已暂停' : stageNames[r.stage]) : '等待任务'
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
              {!!r.jobs.length && (
                <small>
                  {progress(r).complete}/{r.jobs.length}
                </small>
              )}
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
            <img src="./icon.png" width="46" alt="" />
            <h2>等待团队任务</h2>
            <p>任务启动后，在这里查看分工与消息。</p>
            <button onClick={() => act('main')}>打开工作台</button>
          </div>
        ))}
    </div>
  )
}
