import { useState } from 'react'
import {
  ChevronRight,
  Cloud,
  Cpu,
  KeyRound,
  Pencil,
  Plus,
  RefreshCw,
  Terminal,
  Trash2,
} from 'lucide-react'
import {
  channel,
  defaults,
  defaultProfile,
  labels,
  modelName,
  services,
  skills,
  type Profile,
  type Role,
  type Snapshot,
} from '../shared'
import { act, Avatar, Modal } from './common'
import { Quota } from './quota'
import { CodexAction, CodexNote } from './codex'

import { ConnectionEditor } from './connection'
import { moneyText } from '../core/money'
import { differentRates } from '../core/catalog'
const newModel = () => defaultProfile(crypto.randomUUID(), 'openai')
export function Connections({ s, back, direct }: { s: Snapshot; back: () => void; direct: boolean }) {
  const [draft, edit] = useState<Profile | undefined>(() => (direct ? newModel() : undefined))
  const [remove, removeId] = useState('')
  const close = () => {
    edit(undefined)
    removeId('')
  }
  if (draft)
    return <ConnectionEditor s={s} initial={draft} close={direct ? back : close} direct={direct} />
  return (
    <div className="settings">
      <div className="intro">
        <div>
          <h1>模型连接</h1>
          <p>管理你的订阅、API 和本地模型。</p>
        </div>
        <div className="row connect-actions">
          <button className="bare" onClick={back}>
            返回工作台
          </button>
          <button
            className="primary"
            disabled={s.busy || !!s.connecting}
            onClick={() => edit(newModel())}
          >
            <Plus />
            添加模型
          </button>
        </div>
      </div>
      <div className="modelrows">
        {s.profiles.map((p) => {
          const [, billing] = services[p.provider],
            stat = s.stats[p.id]
          const Icon = billing === 'api' ? Cloud : billing === 'local' ? Cpu : Terminal
          return (
            <div key={p.id} className={'modelrow ' + (!p.enabled ? 'off' : '')}>
              <div className="row">
                <i className="providericon">
                  <Icon />
                </i>
                <div className="fill">
                  <h3>{modelName(p)}</h3>
                  <small>
                    {channel[billing]}　L{p.tier}　{p.enabled ? '已启用' : '已停用'}
                    {billing === 'api' && p.input != null && p.output != null && (
                      <span className="row-prices">
                        {' '}
                        · 输入 ${moneyText(p.input)} · 输出 ${moneyText(p.output)} / 百万 Token
                      </span>
                    )}
                  </small>
                </div>
                {p.provider === 'codex' && <CodexAction s={s} p={p} />}
                {p.provider === 'claudePlan' && !s.status[p.id]?.includes('已登录') && (
                  <button
                    disabled={s.busy || (!!s.connecting && s.connecting !== p.id)}
                    onClick={() => act(s.connecting === p.id ? 'cancelConnect' : 'login', p.id)}
                  >
                    {s.connecting === p.id ? '取消' : '官方登录'}
                  </button>
                )}
                <button
                  className="icon"
                  title="重新检测"
                  aria-label="重新检测"
                  disabled={!!s.connecting || s.busy}
                  onClick={() => act('check', p.id)}
                >
                  <RefreshCw />
                </button>
                <button title="编辑模型" disabled={s.busy || !!s.connecting} onClick={() => edit(p)}>
                  <Pencil />
                  编辑
                </button>
                <button
                  className="bare icon"
                  title="移除模型"
                  disabled={s.busy || !!s.connecting}
                  onClick={() => removeId(p.id)}
                >
                  <Trash2 />
                </button>
              </div>
              <div className="providerinfo">
                {s.connecting !== p.id && <span>{s.status[p.id] || '正在检测…'}</span>}
                {billing === 'api' && differentRates(p) && (
                  <button
                    className="bare rate-alert"
                    onClick={() => edit(p)}
                    disabled={s.busy || !!s.connecting}
                  >
                    {p.input == null ? '已有目录价' : '与目录价不同'} · 核对价格
                    <ChevronRight size={13} />
                  </button>
                )}
                {p.provider === 'codex' ? (
                  <Quota s={s} id={p.id} />
                ) : (
                  billing === 'subscription' && <span>额度未知</span>
                )}
                {stat && (
                  <span>
                    {stat.success} 次成功 · {stat.failure} 次失败 · 平均约{' '}
                    {(stat.latency / 1000).toFixed(1)} s{' '}
                    {stat.blockedUntil > Date.now() ? '· 暂时冷却' : ''}
                  </span>
                )}
              </div>
              {p.provider === 'codex' && <CodexNote p={p} s={s} />}
            </div>
          )
        })}
      </div>
      <details className="guides">
        <summary>如何选择连接方式？</summary>
        <div className="guide">
          <p>
            <Terminal />
            订阅 CLI
          </p>
          <div>
            Codex 和 Claude Code 通过各自的官方 CLI 登录。Kimi Code 和 Zcode
            需要你先在官方工具完成登录并确认套餐。OmniTeam 不导入登录令牌。
          </div>
          <p>
            <KeyRound />
            API
          </p>
          <div>
            支持 OpenAI、DeepSeek、GLM、Kimi、MiniMax、Qwen、Claude、Gemini、OpenRouter
            和兼容服务。密钥经过系统加密，价格用于美元估算。
          </div>
          <p>
            <Cpu />
            本地
          </p>
          <div>启动 Ollama 后，添加已安装模型。默认只访问 127.0.0.1:11434。</div>
        </div>
      </details>
      <details>
        <summary>Claude Code 的两种连接有什么区别？</summary>
        <p>
          订阅连接要求官方 CLI 返回已登录的 Claude 套餐。独立 API 连接使用你单独保存的 API
          Key，需设置正数预算。两者不会互相借用凭据。请在厂商账户检查额外付费设置。
        </p>
      </details>
      {remove && (
        <Modal name="移除模型连接？" close={close}>
          <p>该连接及其加密密钥将从本地删除，已有任务记录保留。</p>
          <button
            className="danger right"
            onClick={async () => {
              await act('remove', remove)
              close()
            }}
          >
            确认移除
          </button>
        </Modal>
      )}
    </div>
  )
}
export function Team({ s }: { s: Snapshot }) {
  const [draft, edit] = useState<Role>()
  const close = () => edit(undefined)
  const update = (o: Partial<Role>) => edit({ ...draft!, ...o })
  return (
    <div className="settings">
      <div className="intro">
        <div>
          <h1>团队角色</h1>
          <p>负责人按职责选人。默认按任务动态路由，也可以锁定指定模型。</p>
        </div>
        <button
          className="primary"
          disabled={s.busy}
          onClick={() =>
            edit({
              id: 'r' + crypto.randomUUID(),
              name: '',
              skill: 'analysis',
              duty: '',
              enabled: true,
              pin: null,
            })
          }
        >
          <Plus />
          新建角色
        </button>
      </div>
      {s.roles.map((r) => (
        <button
          key={r.id}
          disabled={s.busy}
          className={'rolerow ' + (!r.enabled ? 'off' : '')}
          onClick={() => edit(r)}
        >
          <Avatar id={r.id} size={40} />
          <div className="fill">
            <h3>
              {r.name}
              <small>{labels[r.skill]}</small>
            </h3>
            <p>{r.duty}</p>
          </div>
          <small>{!r.enabled ? '已停用' : r.pin ? '已锁定模型' : '自动路由'}</small>
          <ChevronRight />
        </button>
      ))}
      {draft && (
        <Modal name="角色设置" close={close}>
          <label>
            显示名称
            <input
              value={draft.name}
              maxLength={36}
              onChange={(e) => update({ name: e.target.value })}
            />
          </label>
          <label>
            具体职责
            <textarea
              rows={4}
              value={draft.duty}
              maxLength={800}
              onChange={(e) => update({ duty: e.target.value })}
            />
          </label>
          <label>
            所需能力
            <select
              value={draft.skill}
              onChange={(e) => update({ skill: e.target.value as Role['skill'], pin: null })}
            >
              {skills.map((k) => (
                <option key={k} value={k}>
                  {labels[k]}
                </option>
              ))}
            </select>
          </label>
          <label>
            指定模型
            <select value={draft.pin || ''} onChange={(e) => update({ pin: e.target.value || null })}>
              <option value="">自动路由</option>
              {s.profiles
                .filter((p) => p.skills.includes(draft.skill))
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {modelName(p)}
                  </option>
                ))}
            </select>
          </label>
          <div className="row">
            <label>
              <input
                type="checkbox"
                checked={draft.enabled}
                disabled={['leader', 'reviewer'].includes(draft.id)}
                onChange={(e) => update({ enabled: e.target.checked })}
              />
              启用
            </label>
            <div className="fill" />
            {!defaults.some((r) => r.id === draft.id) && s.roles.some((r) => r.id === draft.id) && (
              <button
                className="danger"
                onClick={async () => {
                  await act('dropRole', draft.id)
                  close()
                }}
              >
                删除角色
              </button>
            )}
            <button
              className="primary"
              onClick={async () => {
                await act('role', draft)
                close()
              }}
            >
              保存角色
            </button>
          </div>
        </Modal>
      )}
    </div>
  )
}
