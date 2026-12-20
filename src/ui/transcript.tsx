import { useRef, useState, useLayoutEffect, useEffect } from 'react'
import { ArrowDown, ArrowRight } from 'lucide-react'
import { activities, exchanges, live, type Run, type Snapshot } from '../shared'
import { involves, teamActivity, pendingCalls, relatedMessage } from '../core/activity'
import { Avatar, conciseModel, member, formatTime, incoming } from './common'
import { Elapsed } from './activity'

function SlowRequest({ start, minutes, local }: { start: number; minutes: number; local: boolean }) {
  const [slow, update] = useState(false)
  useEffect(() => {
    const left = start + 45000 - Date.now()
    if (left <= 0) {
      update(true)
      return
    }
    const timer = setTimeout(() => update(true), left)
    return () => clearTimeout(timer)
  }, [start])
  if (!slow) return null
  return (
    <small className="waiting-note">
      {local ? '本地模型首次加载可能较慢。' : '还在等待服务商返回结果。'}单次调用上限 {minutes} 分钟。
    </small>
  )
}
export function Transcript({
  r,
  filter,
  select,
  target,
  receipt,
  link,
}: {
  r: Run
  filter: string
  select: (id: string) => void
  target?: Snapshot['focus']
  receipt: (sequence: number, event: number) => void
  link: (index: number) => void
}) {
  const [all, set] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const follow = useRef(true)
  const [unread, update] = useState(false)
  const role = filter.startsWith('@') ? filter.slice(1) : undefined
  const list = r.events.flatMap((e, index) =>
    (role ? involves(e, role) : !filter || e.job === filter) &&
    (all || e.kind === 'message' || e.kind === 'issue' || e.waitUntil)
      ? [{ e, index }]
      : [],
  )
  const people = teamActivity(r)
  const active = pendingCalls(r, filter)
  const oldest = active.at(0)
  const current = list.at(-1)?.index
  useLayoutEffect(() => {
    const container = root.current!.parentElement!
    const watch = () => {
      follow.current = container.scrollHeight - container.clientHeight - container.scrollTop < 60
      if (follow.current) update(false)
    }
    container.addEventListener('scroll', watch)
    return () => container.removeEventListener('scroll', watch)
  }, [])
  useLayoutEffect(() => {
    if (live(r.stage) && (target?.event == null || (current ?? -1) > target.event)) {
      const area = root.current!.parentElement!
      if (follow.current) area.scrollTop = area.scrollHeight
      else update(true)
    }
  }, [current])
  useLayoutEffect(() => {
    if (target?.event != null) {
      const row = root.current!.querySelector<HTMLElement>('[data-entry="' + target.event + '"]')
      row?.scrollIntoView({ block: 'center' })
      row?.focus({ preventScroll: true })
    }
  }, [target?.id])
  return (
    <div className="transcript" ref={root}>
      <div className="row filters">
        <select aria-label="按子任务筛选" value={filter} onChange={(e) => select(e.target.value)}>
          <option value="">全部交接</option>
          <optgroup label="成员往来">
            {people.map((m) => (
              <option key={m.id} value={'@' + m.id}>
                {member(r, m.id)} · {m.messages} 条
              </option>
            ))}
          </optgroup>
          {!!r.jobs.length && (
            <optgroup label="子任务">
              {r.jobs.map((j) => (
                <option key={j.id} value={j.id}>
                  {j.id} · {member(r, j.role)}
                </option>
              ))}
            </optgroup>
          )}
        </select>
        <div className="fill" />
        <label className="row">
          <input type="checkbox" checked={all} onChange={() => set(!all)} />
          显示路由和调用回执
        </label>
      </div>
      {list.map(({ e, index }) => {
        const source =
          e.sourceCall == null
            ? undefined
            : r.events.find((a) => a.route?.sequence === e.sourceCall)?.route
        const prior = relatedMessage(r, e)
        const focused = target?.event === index
        return (
          <article
            className={'event ' + e.kind + (focused ? ' focused' : '')}
            key={index}
            data-entry={index}
            tabIndex={-1}
          >
            <Avatar id={e.from} size={30} />
            <div className="fill">
              <div className="row">
                <strong>{member(r, e.from)}</strong>
                <ArrowRight size={13} />
                <span>{member(r, e.to)}</span>
                {e.exchange && (
                  <span className={'exchange ' + e.exchange}>
                    {e.round ? '第' + e.round + '轮 · ' : ''}
                    {e.exchange === 'question' && prior
                      ? prior.e.exchange === 'answer'
                        ? '追问'
                        : prior.e.from === e.from
                          ? '改询'
                          : '转询'
                      : exchanges[e.exchange]}
                  </span>
                )}
                {e.job && <span className="job-id">{e.job}</span>}
                {e.revision && <span className="job-id">修订 {e.revision}</span>}
                {source && (
                  <button
                    type="button"
                    className="event-model"
                    onClick={() => receipt(source.sequence, index)}
                    aria-label={'查看调用 #' + source.sequence + ' 的回执'}
                    title={'调用 #' + source.sequence + ' · ' + source.model}
                  >
                    <span>{conciseModel(source.model)}</span>
                  </button>
                )}
                <time>{formatTime(e.at)}</time>
              </div>
              {prior && (
                <button
                  className="bare reply-context"
                  title={'回到 ' + member(r, prior.e.from) + ' 的消息'}
                  onClick={() => link(prior.index)}
                >
                  <span>{member(r, prior.e.from)}</span>
                  <span>{prior.e.text}</span>
                </button>
              )}
              {e.blocker && e.blocker !== e.text && <small className="obstacle">{e.blocker}</small>}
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
          </article>
        )
      })}
      {!list.length && !active.length && (
        <p className="muted">{live(r.stage) ? '等待成员发出消息。' : '没有符合条件的交接。'}</p>
      )}
      {!!active.length && (
        <div className="live-lines" role="status">
          {active.map((c) => (
            <div key={c.route?.sequence} className="row">
              <Avatar id={c.role} size={24} />
              <strong>{member(r, c.role)}</strong>
              <span>{c.route?.activity ? activities[c.route.activity] : '执行中'}</span>
              <small className="fill" title={c.model}>
                {conciseModel(c.model)}
              </small>
              {!!c.route?.receivedBytes && (
                <span title="已接收的本地响应正文大小，Token 以模型回执为准">
                  {incoming(c.route.receivedBytes)}
                </span>
              )}
              {c.started != null && <Elapsed start={c.started} short />}
            </div>
          ))}
          {oldest?.started != null && !oldest.route?.receivedBytes && (
            <SlowRequest
              key={oldest.route?.sequence}
              start={oldest.started}
              minutes={r.spec.timeoutMinutes ?? 4}
              local={oldest.billing === 'local'}
            />
          )}
        </div>
      )}
      {unread && (
        <button
          className="jump-bottom"
          onClick={() => {
            const area = root.current!.parentElement!
            area.scrollTop = area.scrollHeight
            follow.current = true
            update(false)
          }}
        >
          <ArrowDown />
          最新消息
        </button>
      )}
    </div>
  )
}
