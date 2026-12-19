import { useState } from 'react'
import { ArrowRight, Check, ChevronDown, Users } from 'lucide-react'
import {
  eligibleRoles,
  assignmentsMatch,
  modelName,
  isWorker,
  type RequestSpec,
  type Snapshot,
  type Profile,
  type Role,
} from '../shared'
import { Avatar, Modal } from './common'

export function roster(s: Snapshot, models: Profile[], spec: RequestSpec) {
  const roles = eligibleRoles(s.roles, models, spec)
  const pool = roles.filter(isWorker)
  const assigned = !!spec.workers
  const ready =
    assignmentsMatch(roles, spec) &&
    pool.length > 0 &&
    roles.length - pool.length === 2 &&
    (!assigned || pool.length === spec.workers?.length)
  return { roles, pool, ready, assigned }
}

export function Roster({
  s,
  models,
  spec,
  select,
}: {
  s: Snapshot
  models: Profile[]
  spec: RequestSpec
  select: (ids?: string[], assignments?: RequestSpec['assignments']) => void
}) {
  const { roles, pool, assigned } = roster(s, models, spec)
  const [open, setOpen] = useState(false)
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
    change(updated)
  }
  return (
    <>
      <button
        className="roster"
        aria-label="调整本轮团队"
        title="为本轮选择可参与的成员"
        onClick={() => {
          change(spec.workers?.filter((id) => available.includes(id)))
          setPins(spec.assignments || [])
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
            {assigned ? '指定范围' : '自动组队'} <ChevronDown size={13} />
            <small>
              {pool.length} 个候选角色
              {spec.assignments?.length ? ' · ' + spec.assignments.length + ' 项指定' : ''}
            </small>
          </span>
        </span>
        <span className="handoff-line">
          <ArrowRight size={15} />
        </span>
        {endpoint('reviewer', '交叉审核')}
      </button>
      {open && (
        <Modal name="调整本轮团队" close={() => setOpen(false)}>
          <p>负责人只会从选中的成员里分配任务，审核员负责独立复核。这里的选择仅适用于本次任务。</p>
          <div className="row modes">
            <button className={choice ? '' : 'active'} onClick={() => change(undefined)}>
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
          <div className="row end">
            <button onClick={() => setOpen(false)}>取消</button>
            <button
              className="primary"
              disabled={!chosen.length || !matches}
              onClick={() => {
                select(choice, bindings.length ? bindings : undefined)
                setOpen(false)
              }}
            >
              确定 · {chosen.length}
            </button>
          </div>
        </Modal>
      )}
    </>
  )
}
