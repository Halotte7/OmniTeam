import { useState } from 'react'
import { ArrowRight, Check, ChevronDown, Users } from 'lucide-react'
import {
  eligibleRoles,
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
  select: (ids?: string[]) => void
}) {
  const { roles, pool, assigned } = roster(s, models, spec)
  const [open, setOpen] = useState(false)
  const [choice, change] = useState<string[]>()
  const allowed = eligibleRoles(s.roles, models, { ...spec, workers: undefined }).filter(isWorker)
  const available = allowed.map((r) => r.id)
  const chosen = choice || available
  const endpoint = (id: string, title: string) => {
    const r = roles.find((x) => x.id === id)
    return (
      <span className={'step' + (r ? '' : ' unavailable')}>
        <Avatar id={id} size={30} />
        <span>
          {r?.name || title}
          <small>{title}</small>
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
            <small>{pool.length} 个候选角色</small>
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
          <div className="row end">
            <button onClick={() => setOpen(false)}>取消</button>
            <button
              className="primary"
              disabled={!chosen.length}
              onClick={() => {
                select(choice)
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
