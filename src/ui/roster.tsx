import { useState } from 'react'
import { ArrowRight, Check, ChevronDown, Users } from 'lucide-react'
import {
  eligibleRoles,
  assignmentsMatch,
  modelName,
  validConsultation,
  maxAssignments,
  isWorker,
  type RequestSpec,
  type Snapshot,
  type Profile,
  type Role,
} from '../shared'
import { Avatar } from './common'
import { TaskPanel } from './task-panel'
import { reviewBoundary } from '../core/team'

export function roster(s: Snapshot, models: Profile[], spec: RequestSpec) {
  const roles = eligibleRoles(s.roles, models, spec)
  const pool = roles.filter(isWorker)
  const assigned = !!spec.workers
  const reviewer = reviewBoundary(roles, models, spec)
  const allAllowed = assigned && pool.length <= maxAssignments(spec.calls, !!spec.consultation)
  const ready =
    validConsultation(spec) &&
    (!spec.includeAll || allAllowed) &&
    (!spec.independentReview || !!reviewer) &&
    assignmentsMatch(roles, spec) &&
    pool.length > 0 &&
    roles.length - pool.length === 2 &&
    (!assigned || pool.length === spec.workers?.length)
  return { roles, pool, ready, assigned, reviewer, allAllowed }
}

export function Roster({
  s,
  models,
  spec,
  select,
  open,
  setOpen,
}: {
  s: Snapshot
  models: Profile[]
  spec: RequestSpec
  select: (o: Partial<RequestSpec>) => void
  open: boolean
  setOpen: (show: boolean) => void
}) {
  const { roles, pool, assigned, reviewer } = roster(s, models, spec)
  const [all, requireAll] = useState(false)
  const [independent, reserve] = useState(false)
  const [rounds, setRounds] = useState(spec.dialogueRounds ?? 3)
  const [pair, ask] = useState<RequestSpec['consultation']>()
  const [choice, change] = useState<string[]>()
  const [pins, setPins] = useState<NonNullable<RequestSpec['assignments']>>([])
  const eligible = eligibleRoles(s.roles, models, {
    ...spec,
    workers: undefined,
    assignments: undefined,
  })
  const allowed = eligible.filter(isWorker)
  const available = allowed.map((r) => r.id)
  const chosen = choice || available
  const participants = eligible.filter((r) => !isWorker(r) || chosen.includes(r.id))
  const bindings = pins.filter((a) => participants.some((r) => r.id === a.role))
  const reserved = reviewBoundary(
    eligibleRoles(s.roles, models, { ...spec, workers: choice, assignments: bindings }),
    models,
    spec,
  )
  const candidates = allowed.filter((r) => chosen.includes(r.id))
  const consultation =
    choice && pair && chosen.includes(pair.from) && chosen.includes(pair.to) && all ? pair : undefined
  const tooMany = chosen.length > maxAssignments(spec.calls, !!consultation)
  const matches = assignmentsMatch(
    eligibleRoles(s.roles, models, { ...spec, workers: choice, assignments: bindings }),
    { assignments: bindings },
  )
  const place = (role: string, model: string) => {
    const remaining = pins.filter((a) => a.role !== role)
    setPins(model ? [...remaining, { role, model }] : remaining)
  }
  const endpoint = (id: string, title: string) => {
    const r = roles.find((x) => x.id === id)
    return (
      <span className={'step' + (r ? '' : ' unavailable')}>
        <Avatar id={id} size={30} />
        <span>
          {r?.name || title}
          <small>{spec.assignments?.some((a) => a.role === id) ? '本轮指定模型' : title}</small>
        </span>
      </span>
    )
  }
  const flip = (r: Role) => {
    const updated = chosen.includes(r.id) ? chosen.filter((k) => k !== r.id) : [...chosen, r.id]
    if (pair && (!updated.includes(pair.from) || !updated.includes(pair.to))) ask(undefined)
    change(updated)
  }
  return (
    <>
      <button
        className="roster"
        aria-label="调整本轮团队"
        aria-expanded={open}
        title="为本轮选择可参与的成员"
        onClick={() => {
          if (open) {
            setOpen(false)
            return
          }
          change(spec.workers?.filter((id) => available.includes(id)))
          setPins(spec.assignments || [])
          requireAll(!!spec.includeAll)
          ask(spec.consultation)
          setRounds(spec.dialogueRounds ?? 3)
          reserve(!!spec.independentReview)
          setOpen(true)
        }}
      >
        {endpoint('leader', '任务规划')}
        <span className="handoff-line">
          <ArrowRight size={15} />
        </span>
        <span className="step candidates">
          <span className="stack">
            {pool.slice(0, 5).map((r) => (
              <span key={r.id} title={r.name}>
                <Avatar id={r.id} size={30} />
              </span>
            ))}
            {!pool.length && <Users />}
          </span>
          <span>
            {spec.includeAll ? '全员参与' : assigned ? '指定范围' : '自动组队'} <ChevronDown size={13} />
            <small>
              {pool.length} 个{spec.includeAll ? '工作' : '候选'}角色
              {spec.consultation
                ? ' · 指定问答'
                : spec.dialogueRounds === 0
                  ? ' · 独立处理'
                  : ' · 自主协商'}
              {spec.assignments?.length ? ' · ' + spec.assignments.length + ' 项指定' : ''}
            </small>
          </span>
        </span>
        <span className="handoff-line">
          <ArrowRight size={15} />
        </span>
        {endpoint(
          'reviewer',
          spec.independentReview ? (reviewer || '需重新选择') + ' · 独立审核' : '交叉审核',
        )}
      </button>
      {open && (
        <TaskPanel name="调整本轮团队" close={() => setOpen(false)}>
          <p>只影响本轮任务。负责人负责拆分目标，审核员检查交付结果。</p>
          <div className="row modes">
            <button
              className={choice ? '' : 'active'}
              onClick={() => {
                change(undefined)
                ask(undefined)
                requireAll(false)
              }}
            >
              自动组队
            </button>
            <button className={choice ? 'active' : ''} onClick={() => change(available)}>
              指定范围
            </button>
          </div>
          <div className="rolechoices">
            {s.roles.filter(isWorker).map((r) => {
              const usable = available.includes(r.id)
              return (
                <label key={r.id} className={'row' + (usable ? '' : ' off')}>
                  <input
                    type="checkbox"
                    checked={usable && chosen.includes(r.id)}
                    disabled={!usable}
                    onChange={() => flip(r)}
                  />
                  <Avatar id={r.id} />
                  <span className="fill">
                    {r.name}
                    <small>{r.duty}</small>
                  </span>
                  {!usable ? (
                    <small>{r.enabled ? '没有匹配模型' : '未启用'}</small>
                  ) : chosen.includes(r.id) ? (
                    <Check size={15} />
                  ) : null}
                </label>
              )
            })}
          </div>
          <div className="team-config">
            {!consultation && (
              <div className="dialogue-option">
                <label className="row">
                  <span className="fill">自主协商</span>
                  <select
                    aria-label="自主协商轮数"
                    value={rounds}
                    onChange={(e) => setRounds(Number(e.target.value))}
                  >
                    <option value={0}>关闭</option>
                    {[1, 2, 3, 4].map((v) => (
                      <option key={v} value={v}>
                        每项最多 {v} 轮
                      </option>
                    ))}
                  </select>
                </label>
                <small>
                  {!rounds
                    ? '各自完成分工，保留任务交接和审核。'
                    : spec.calls < 5
                      ? '调用上限不足 5 次，无法安排额外问答。'
                      : '每个子任务和每次修订都可按需提问、追问或转询。每轮多用 2 次调用，优先保留交付和审核。'}
                </small>
              </div>
            )}
            {choice && (
              <div className="team-policy">
                <label className="row">
                  <input
                    type="checkbox"
                    checked={all}
                    onChange={(e) => {
                      requireAll(e.target.checked)
                      if (!e.target.checked) ask(undefined)
                    }}
                  />
                  每位选中成员都要有任务
                </label>
                {candidates.length >= 2 && (
                  <div className="consult-policy">
                    <label className="row">
                      <input
                        type="checkbox"
                        checked={!!consultation}
                        onChange={(e) => {
                          if (e.target.checked) {
                            requireAll(true)
                            ask({ from: candidates[0].id, to: candidates[1].id })
                          } else ask(undefined)
                        }}
                      />
                      指定一次成员问答
                    </label>
                    {consultation && (
                      <>
                        <div className="consult-pair">
                          {(['from', 'to'] as const).map((side) => (
                            <label key={side}>
                              {side === 'from' ? '提问人' : '答复人'}
                              <select
                                aria-label={side === 'from' ? '提问人' : '答复人'}
                                value={consultation[side]}
                                onChange={(e) => {
                                  const id = e.target.value
                                  const other = side === 'from' ? 'to' : 'from'
                                  ask({
                                    ...consultation,
                                    [side]: id,
                                    [other]:
                                      id === consultation[other]
                                        ? consultation[side]
                                        : consultation[other],
                                  })
                                }}
                              >
                                {candidates.map((r) => (
                                  <option key={r.id} value={r.id}>
                                    {r.name}
                                  </option>
                                ))}
                              </select>
                            </label>
                          ))}
                          <ArrowRight size={15} />
                        </div>
                        <small>提问人会先核对，再根据答复交付。至少增加 2 次模型调用。</small>
                      </>
                    )}
                  </div>
                )}
                {all && tooMany && (
                  <small className="notice">
                    {chosen.length > 6
                      ? '最多选择 6 名工作成员。'
                      : '请将调用上限调到至少 ' +
                        (chosen.length + (consultation ? 4 : 2)) +
                        ' 次，或减少成员。'}
                  </small>
                )}
              </div>
            )}
            {(models.length > 1 || spec.independentReview) && (
              <div className="team-policy">
                <label className="row">
                  <input
                    type="checkbox"
                    checked={independent}
                    onChange={(e) => reserve(e.target.checked)}
                  />
                  跨服务商独立审核
                </label>
                {independent && (
                  <small className={reserved ? '' : 'notice'}>
                    {reserved
                      ? '由 ' +
                        reserved +
                        ' 专职复核。规划、起草与重试只使用其他服务商。按接入渠道分组，Ollama 视为一组。'
                      : '需两组可用连接且角色锁定不冲突。自定义网关无法核实来源，不参与本模式。'}
                  </small>
                )}
              </div>
            )}
            {(models.length > 1 || !!spec.assignments?.length) && (
              <details className="model-assignments" open={!!spec.assignments?.length}>
                <summary>
                  本轮模型分工{bindings.length ? ' · 已指定 ' + bindings.length + ' 个角色' : ''}
                </summary>
                <p>只对这一次生效。已指定的成员不会转交其他模型，长期锁定请在团队角色中修改。</p>
                {participants.map((r) => {
                  const target = bindings.find((a) => a.role === r.id)?.model
                  const available = models.filter((m) => m.skills.includes(r.skill))
                  return (
                    <label className="row" key={r.id}>
                      <span>{r.name}</span>
                      <select
                        aria-label={r.name + ' 本轮模型'}
                        disabled={!!r.pin}
                        value={r.pin || target || ''}
                        onChange={(e) => place(r.id, e.target.value)}
                      >
                        {!r.pin && <option value="">自动路由</option>}
                        {target && !available.some((m) => m.id === target) && (
                          <option value={target}>不可用，请重选</option>
                        )}
                        {available.map((m) => (
                          <option value={m.id} key={m.id}>
                            {r.pin ? '长期锁定 · ' : ''}
                            {modelName(m)} · L{m.tier}
                          </option>
                        ))}
                      </select>
                    </label>
                  )
                })}
                {pins.length > 0 && (
                  <button className="bare" onClick={() => setPins([])}>
                    清除本轮指定
                  </button>
                )}
                {!matches && <p className="notice">有指定模型不可用，请重选或清除本轮指定。</p>}
              </details>
            )}
          </div>
          <div className="row end">
            <button onClick={() => setOpen(false)}>取消</button>
            <button
              className="primary"
              disabled={
                !chosen.length || !matches || (independent && !reserved) || (!!choice && all && tooMany)
              }
              onClick={() => {
                select({
                  workers: choice,
                  assignments: bindings.length ? bindings : undefined,
                  includeAll: !!choice && all,
                  consultation,
                  dialogueRounds: consultation ? undefined : rounds,
                  independentReview: independent,
                })
                setOpen(false)
              }}
            >
              确定 · {chosen.length}
            </button>
          </div>
        </TaskPanel>
      )}
    </>
  )
}
