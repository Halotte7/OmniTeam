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
  type Provider,
  type Role,
  type Snapshot,
} from '../shared'
import { act, Avatar, currentProject, Modal, Copy } from './common'
import { Quota } from './quota'
import { CodexAction, CodexNote } from './codex'

const providerIds = Object.keys(services) as Provider[]
export function Connections({ s }: { s: Snapshot }) {
  const [draft, edit] = useState<Profile>(),
    [key, setKey] = useState(''),
    [remove, removeId] = useState(''),
    [local, setLocal] = useState<string[]>([])
  const [saving, busy] = useState(false)
  const update = (changes: Partial<Profile>) => edit((d) => ({ ...d!, ...changes }))
  const kind = draft ? services[draft.provider][1] : '',
    fmt = draft ? services[draft.provider][2] : ''
  const cli = ['codex', 'claude', 'kimi', 'zcode'].includes(fmt)
  const close = () => {
    edit(undefined)
    setKey('')
    removeId('')
  }
  const stored = s.profiles.find((p) => p.id === draft?.id)
  async function save() {
    busy(true)
    try {
      await act('model', { profile: draft, key })
      close()
    } finally {
      busy(false)
    }
  }
  return (
    <div className="settings">
      <div className="intro">
        <div>
          <h1>模型连接</h1>
          <p>区分订阅、本地与按量计费服务。只有本轮授权的连接会接到任务。</p>
        </div>
        <button
          className="primary"
          disabled={s.busy || !!s.connecting}
          onClick={() => edit(defaultProfile(crypto.randomUUID(), 'openai'))}
        >
          <Plus />
          添加模型
        </button>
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
            支持 OpenAI、DeepSeek、GLM、Kimi、MiniMax、Qwen、Claude、Gemini
            和兼容服务。密钥经过系统加密，定价用于美元估算。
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
      {draft && (
        <Modal name={stored ? '编辑模型' : '添加模型'} close={close}>
          <label>
            服务与计费方式
            <select
              value={draft.provider}
              disabled={!!stored}
              onChange={(e) => {
                setKey('')
                edit(defaultProfile(draft.id, e.target.value as Provider))
              }}
            >
              {(['subscription', 'api', 'local'] as const).map((k) => (
                <optgroup label={channel[k]} key={k}>
                  {providerIds
                    .filter((i) => services[i][1] === k)
                    .map((i) => (
                      <option key={i} value={i}>
                        {services[i][0]} · {channel[k]}
                      </option>
                    ))}
                </optgroup>
              ))}
            </select>
          </label>
          {draft.provider === 'compatible' && (
            <label>
              完整 Chat Completions 地址
              <input
                placeholder="https://example.org/v1/chat/completions"
                value={draft.endpoint}
                onChange={(e) => update({ endpoint: e.target.value })}
              />
            </label>
          )}
          <div className="formgrid">
            <label>
              模型 ID
              <input
                list="local"
                disabled={fmt === 'zcode'}
                value={draft.model}
                placeholder={
                  fmt === 'zcode'
                    ? '使用 Zcode 中设置的模型'
                    : kind === 'subscription'
                      ? '留空使用 CLI 默认'
                      : '填写服务商模型 ID'
                }
                onChange={(e) => update({ model: e.target.value })}
              />
            </label>
            <label>
              能力等级
              <select
                value={draft.tier}
                onChange={(e) => update({ tier: +e.target.value as Profile['tier'] })}
              >
                <option value="1">L1 · 轻量</option>
                <option value="2">L2 · 均衡</option>
                <option value="3">L3 · 复杂任务</option>
              </select>
            </label>
          </div>
          {cli && (
            <label>
              官方可执行文件路径
              <input
                value={draft.binary}
                placeholder="留空从 PATH 自动查找"
                onChange={(e) => update({ binary: e.target.value })}
              />
            </label>
          )}
          {draft.provider === 'codex' && (
            <label>
              ChatGPT 登录目录
              <select
                value={draft.separateLogin ? 'own' : 'default'}
                onChange={(e) => update({ separateLogin: e.target.value === 'own' })}
              >
                <option value="default">复用本机 Codex 登录</option>
                <option value="own">OmniTeam 独立登录</option>
              </select>
              <small>两种方式均由官方 CLI 管理凭据。切换后请重新检查登录状态。</small>
            </label>
          )}
          {kind === 'local' && (
            <>
              <label>
                Ollama 本机端口
                <input
                  type="number"
                  min="1024"
                  max="65535"
                  value={draft.localPort ?? 11434}
                  onChange={(e) => {
                    setLocal([])
                    update({ localPort: +e.target.value, model: '' })
                  }}
                />
              </label>
              <p>只访问 127.0.0.1。请选择你信任的 Ollama 服务。</p>
              <button
                onClick={async () => {
                  const items = await act('local', draft.localPort ?? 11434)
                  setLocal(items)
                  if (items.length) update({ model: items[0] })
                }}
              >
                读取本地模型
              </button>
              <datalist id="local">
                {local.map((t) => (
                  <option value={t} key={t} />
                ))}
              </datalist>
            </>
          )}
          {kind === 'subscription' && (
            <p>
              仅用于已登录的官方订阅。
              {fmt === 'codex'
                ? '只接收 ChatGPT 登录，使用只读临时会话。支持手动查询官方额度。'
                : fmt === 'claude'
                  ? '需支持 --safe-mode 和 --restricted 的官方 CLI。请在 Claude 账户内核对额外付费设置。'
                  : fmt === 'kimi'
                    ? '需支持 --agent-file 的 Kimi Code 版本，工具列表设为空。'
                    : '使用 plan 模式和工具限制，不提供系统级沙箱。请仅使用受信任、无额外扩展的配置。'}
            </p>
          )}
          {kind === 'api' && (
            <>
              <label>
                API Key
                <input
                  type="password"
                  autoComplete="off"
                  value={key}
                  onChange={(e) => setKey(e.target.value)}
                  placeholder={
                    s.keys.includes(draft.id) ? '已加密，留空保持不变' : '只保存到系统加密存储'
                  }
                />
              </label>
              <div className="formgrid">
                <label>
                  输入单价（美元 / 百万）
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={draft.input ?? ''}
                    onChange={(e) => update({ input: +e.target.value || null })}
                  />
                </label>
                <label>
                  输出单价（美元 / 百万）
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={draft.output ?? ''}
                    onChange={(e) => update({ output: +e.target.value || null })}
                  />
                </label>
              </div>
              <p>
                请按你的套餐填写保守单价。缓存、思考、最低扣费等可能产生差异。
                {fmt === 'claude' ? 'Claude Code 使用 --bare 模式和独立 API 计费。' : ''}
              </p>
            </>
          )}
          <h3>可承担的职责</h3>
          <div className="row checks">
            {skills.map((k) => (
              <label key={k}>
                <input
                  type="checkbox"
                  checked={draft.skills.includes(k)}
                  onChange={(e) =>
                    update({
                      skills: e.target.checked
                        ? [...draft.skills, k]
                        : draft.skills.filter((a) => a !== k),
                    })
                  }
                />
                {labels[k]}
              </label>
            ))}
          </div>
          <div className="row">
            <label>
              <input
                type="checkbox"
                checked={draft.enabled}
                onChange={(e) => update({ enabled: e.target.checked })}
              />
              启用
            </label>
            <div className="fill" />
            <button disabled={saving} className="primary" onClick={save}>
              保存连接
            </button>
          </div>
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
export function Memory({ s }: { s: Snapshot }) {
  const p = currentProject(s),
    [text, set] = useState(p.memory)
  return (
    <div className="settings">
      <h1>项目记忆</h1>
      <p>团队可在后续任务中共享这些信息。只有你主动保存的内容才会加入。请勿填写密钥或隐私数据。</p>
      <div className="memory">
        <label>
          {p.name}
          <textarea
            rows={12}
            maxLength={5000}
            placeholder="记录项目约束、技术决策、术语或上轮审核结论…"
            value={text}
            onChange={(e) => set(e.target.value)}
          />
        </label>
        <div className="row">
          <small>{text.length} / 5000</small>
          <div className="fill" />
          <Copy text={text} />
          <button
            disabled={s.busy || text === p.memory}
            className="primary"
            onClick={() => act('memory', text)}
          >
            {text === p.memory ? '已同步' : '保存记忆'}
          </button>
        </div>
      </div>
      <p className="wrap">项目位置　{p.root}</p>
      <button onClick={() => act('reveal')}>打开项目目录</button>
    </div>
  )
}
