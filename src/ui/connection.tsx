import { useEffect, useRef, useState } from 'react'
import {
  ArrowLeft,
  Check,
  ChevronDown,
  Cloud,
  Cpu,
  KeyRound,
  RefreshCw,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Terminal,
} from 'lucide-react'
import {
  defaultProfile,
  labels,
  services,
  skills,
  modelName,
  profileSchema,
  type Billing,
  type Profile,
  type Provider,
  type Snapshot,
} from '../shared'
import { catalog, findModels, matchPrice, pricedFields, type Market } from '../core/catalog'
import { moneyValue } from '../core/money'
import { act } from './common'
import { ModelPicker } from './model-picker'
import { RateCard, type RateMode } from './rate-card'

const channels = [
  ['api', 'API', Cloud, '按用量计费', 'openai'],
  ['subscription', '订阅', Terminal, '官方工具登录', 'codex'],
  ['local', '本地', Cpu, 'Ollama', 'ollama'],
] as const
const options = (Object.keys(services) as Provider[]).sort(
  (a, b) => Number(a === 'claudeCode') - Number(b === 'claudeCode'),
)
const notes = {
  codex: '使用官方 Codex CLI 的 ChatGPT 登录。OmniTeam 会检测本机登录状态。',
  claudePlan: '使用 Claude Code 官方套餐。请在 Claude 账户核对额外付费设置。',
  kimiCode: '请先在 Kimi Code 官方工具中登录并确认套餐。需要支持 --agent-file 的版本。',
  zcode: '使用 Zcode 的模型和登录状态。请仅使用受信任的配置，计划模式不能提供系统级隔离。',
} as Partial<Record<Provider, string>>
function hostFor(p: Profile) {
  if (p.provider === 'claudeCode') return 'api.anthropic.com'
  const url = p.endpoint || services[p.provider][3]
  try {
    return new URL(url).host
  } catch {
    return ''
  }
}
function message(e: unknown) {
  return e instanceof Error ? e.message : '操作失败，请稍后重试'
}

export function ConnectionEditor({
  s,
  initial,
  close,
  direct,
}: {
  s: Snapshot
  initial: Profile
  close: () => void
  direct: boolean
}) {
  const editing = s.profiles.some((p) => p.id === initial.id)
  const [choice, setChoice] = useState({ provider: initial.provider, model: initial.model })
  const { provider } = choice
  const pick = (provider: Provider, model = '') => setChoice({ provider, model })
  const [autoSearch, setAutomatic] = useState(s.autoPrices ?? true)
  const [prefError, preferenceIssue] = useState('')
  const automatic = (enabled: boolean) => {
    setAutomatic(enabled)
    preferenceIssue('')
    void act('autoPrices', enabled).catch(() =>
      preferenceIssue('未能保存联网偏好，本次选择仅在当前页面生效。'),
    )
  }
  const [saving, busy] = useState(false)
  const kind = services[provider][1]
  const container = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const parent = container.current?.closest('main')
    if (parent) parent.scrollTop = 0
    if (!editing && provider === initial.provider && !choice.model)
      container.current
        ?.querySelector<HTMLInputElement>('input[role="combobox"]')
        ?.focus({ preventScroll: true })
    if (!editing && choice.model)
      container.current
        ?.querySelector<HTMLInputElement>('input[type=password]')
        ?.focus({ preventScroll: true })
  }, [provider])
  useEffect(() => {
    const escape = (e: KeyboardEvent) => {
      if (!saving && e.key === 'Escape' && !e.isComposing && !document.querySelector('dialog[open]'))
        close()
    }
    addEventListener('keydown', escape)
    return () => removeEventListener('keydown', escape)
  }, [close, saving])
  const seed = editing ? initial : { ...defaultProfile(initial.id, provider), model: choice.model }
  return (
    <div ref={container} className="settings connection-editor">
      <div className="connection-head">
        <button
          className="bare icon"
          aria-label="关闭"
          title={direct ? '返回任务' : '返回模型连接'}
          disabled={saving}
          onClick={close}
        >
          <ArrowLeft />
        </button>
        <h1>{editing ? '编辑模型' : '添加模型'}</h1>
        {direct && <small>完成后返回任务草稿</small>}
      </div>
      {prefError && (
        <p role="alert" className="field-warning">
          {prefError}
        </p>
      )}
      {!editing && (
        <div className="channel-choices" role="group" aria-label="连接类型">
          {channels.map(([id, label, Icon, desc, base]) => (
            <button
              key={id}
              disabled={saving}
              aria-label={label}
              aria-pressed={kind === id}
              onClick={() => {
                if (kind !== id) pick(base)
              }}
            >
              <Icon />
              <span>
                {label}
                <small>{desc}</small>
              </span>
              {id === kind && <Check />}
            </button>
          ))}
        </div>
      )}
      <ConnectionForm
        key={provider}
        {...{ s, seed, kind, editing, saving, busy, pick, close, autoSearch, automatic }}
      />
    </div>
  )
}

type FormProps = {
  s: Snapshot
  seed: Profile
  kind: Billing
  editing: boolean
  saving: boolean
  busy: (b: boolean) => void
  pick: (p: Provider, model?: string) => void
  autoSearch: boolean
  automatic: (auto: boolean) => void
  close: () => void
}
function ConnectionForm({
  s,
  seed,
  kind,
  editing,
  saving,
  busy,
  pick,
  close,
  autoSearch,
  automatic,
}: FormProps) {
  const [p, set] = useState(seed)
  const { provider } = p
  const [key, enter] = useState('')
  const secretInput = useRef<HTMLInputElement>(null)
  const [reuse, copy] = useState('')
  const [priceMode, rateMode] = useState<RateMode>(editing && seed.input != null ? 'saved' : 'auto')
  const [raw, type] = useState(['', ''])
  const [market, prices] = useState<Market>()
  const [priceIssue, report] = useState('')
  const [fetching, loading] = useState(false)
  const [typed, mark] = useState(false)
  const [filtering, filter] = useState(false)
  const [advanced, expand] = useState(false)
  const [account, list] = useState<string[]>()
  const [reading, wait] = useState(false)
  const [readIssue, warn] = useState('')
  const [problem, fail] = useState('')
  const [tierOverride, lock] = useState(editing)
  const listSeq = useRef(0)
  const priceSeq = useRef(0)
  const local = kind === 'local',
    api = kind === 'api',
    sub = kind === 'subscription'
  const router = provider === 'openrouter',
    custom = provider === 'compatible'
  const endpoint = p.endpoint.trim()
  const saved = editing && seed.endpoint === endpoint && s.keys.includes(seed.id)
  const canQuery = !!(key.trim() || reuse || saved) && (!custom || !!hostFor(p))
  const sources =
    !editing && provider !== 'claudeCode' && api
      ? s.profiles.filter(
          (x) => x.provider === p.provider && s.keys.includes(x.id) && x.endpoint === endpoint,
        )
      : []
  const original =
    editing && seed.model === p.model.trim() && seed.endpoint === endpoint ? seed : undefined
  const offer = matchPrice(provider, p.model, market)
  const cross = !editing && !key && !reuse && !account && api && !custom && !router
  const model = p.model.trim()
  const suggesting =
    api &&
    filtering &&
    !!model &&
    !offer &&
    !original &&
    priceMode === 'auto' &&
    !account?.includes(model) &&
    findModels(provider, model, account, market, cross).length > 0
  const tier = tierOverride ? p.tier : (offer?.tier ?? p.tier)
  const update = (o: Partial<Profile>) => {
    set((old) => ({ ...old, ...o }))
    fail('')
  }
  const choose = (id: string, editingQuery = false) => {
    if (id.trim() !== p.model.trim()) {
      rateMode(
        seed.model === id.trim() && seed.endpoint === endpoint && editing && seed.input != null
          ? 'saved'
          : 'auto',
      )
      type(['', ''])
    }
    mark(true)
    filter(editingQuery)
    update({ model: id })
    if (api && id && !editingQuery && !editing && !key && !reuse)
      requestAnimationFrame(() => secretInput.current?.focus())
  }
  const clearAccount = () => {
    listSeq.current++
    list(undefined)
    warn('')
    wait(false)
  }
  async function accountModels(port = p.localPort) {
    const seq = ++listSeq.current
    wait(true)
    warn('')
    try {
      const ids: string[] = local
        ? await act('local', port ?? 11434)
        : await act('accountModels', {
            provider,
            endpoint,
            key: key.trim() || undefined,
            source: reuse || (!key.trim() && saved ? seed.id : undefined),
          })
      if (seq !== listSeq.current) return
      list(ids)
      if (!ids.length) warn('未发现已安装的模型。请检查 Ollama 和端口。')
      if (ids.length === 1) {
        if (api) mark(true)
        set((prev) => (prev.model ? prev : { ...prev, model: ids[0] }))
      }
    } catch (e) {
      if (seq === listSeq.current) warn(local ? '未连上 Ollama。请启动本机服务或调整端口。' : message(e))
    } finally {
      if (seq === listSeq.current) wait(false)
    }
  }
  async function lookup() {
    if (!api || custom) return
    const seq = ++priceSeq.current
    loading(true)
    report('')
    try {
      const response: Market = await act('prices', provider)
      if (seq === priceSeq.current && response.provider === provider) prices(response)
    } catch (e) {
      if (seq === priceSeq.current) report(message(e))
    } finally {
      if (seq === priceSeq.current) loading(false)
    }
  }
  useEffect(
    () => () => {
      listSeq.current++
      priceSeq.current++
    },
    [],
  )
  useEffect(() => {
    if (!local) return
    const port = p.localPort ?? 11434
    if (!Number.isInteger(port) || port < 1024 || port > 65535) return
    const t = setTimeout(() => {
      void accountModels(port)
    }, 300)
    return () => clearTimeout(t)
  }, [p.localPort])
  useEffect(() => {
    if (!api || custom || !autoSearch || market || fetching || priceIssue || priceMode === 'manual')
      return
    if (!router && (!typed || offer || !p.model.trim() || suggesting)) return
    const t = setTimeout(
      () => {
        void lookup()
      },
      router ? 0 : 650,
    )
    return () => clearTimeout(t)
  }, [p.model, priceMode, market, typed, autoSearch, fetching, priceIssue, suggesting])
  const manual = priceMode === 'manual'
  const input = moneyValue(raw[0], 'rate'),
    output = moneyValue(raw[1], 'rate')
  const unpriced = api && !manual && priceMode === 'auto' && !offer
  const issue = suggesting
    ? '请从匹配结果中选择模型'
    : !model && !sub
      ? '请选择或填写模型 ID'
      : !profileSchema.shape.model.safeParse(model).success
        ? '请检查模型 ID，不能包含空格'
        : custom && !endpoint
          ? '请填写兼容接口的 HTTPS 地址'
          : api && !canQuery
            ? '请输入 API Key 或选择已保存的密钥'
            : manual && (input == null || output == null)
              ? '请填写两项有效小数，最高 100,000 美元'
              : !p.skills.length
                ? '请至少选择一项职责'
                : ''
  async function save() {
    if (saving || issue) return
    busy(true)
    fail('')
    try {
      const costs = !api
        ? pricedFields()
        : manual
          ? { input, output, pricing: undefined }
          : priceMode === 'saved' && original
            ? { input: original.input, output: original.output, pricing: original.pricing }
            : pricedFields(offer)
      await act('model', {
        profile: { ...p, model, tier, endpoint, ...costs },
        key: api ? key.trim() || undefined : undefined,
        reuse: reuse || undefined,
      })
      close()
    } catch (e) {
      fail(message(e))
    } finally {
      busy(false)
    }
  }
  const providerSelect = (
    <label>
      服务商
      <select
        value={provider}
        disabled={editing || saving}
        aria-label="服务商"
        onChange={(e) => pick(e.target.value as Provider)}
      >
        {options
          .filter((i) => services[i][1] === kind)
          .map((i) => (
            <option key={i} value={i}>
              {services[i][0]}
            </option>
          ))}
      </select>
    </label>
  )
  const picker = (
    <ModelPicker
      value={p.model}
      {...{ provider, account, market }}
      select={choose}
      switchTo={cross ? pick : undefined}
    />
  )
  return (
    <div className="connection-body">
      <fieldset
        disabled={saving}
        className={
          'channel-form ' + kind + (api && !editing && !custom && !router ? ' search-first' : '')
        }
      >
        <div className="destination">
          {!local && providerSelect}
          {custom && (
            <label>
              完整 Chat Completions 地址
              <input
                value={p.endpoint}
                onChange={(e) => {
                  clearAccount()
                  copy('')
                  enter('')
                  type(['', ''])
                  rateMode('auto')
                  update({ endpoint: e.target.value, model: '' })
                }}
                placeholder="https://example.org/v1/chat/completions"
                autoComplete="off"
                spellCheck={false}
              />
            </label>
          )}
          {api && (
            <>
              {sources.length > 0 && (
                <label>
                  使用密钥
                  <select
                    value={reuse}
                    onChange={(e) => {
                      clearAccount()
                      enter('')
                      copy(e.target.value)
                      fail('')
                    }}
                  >
                    <option value="">输入新密钥</option>
                    {sources.map((source, i) => (
                      <option value={source.id} key={source.id}>
                        复用 {i + 1} · {modelName(source)}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {!reuse && (
                <label>
                  API Key
                  <input
                    type="password"
                    ref={secretInput}
                    autoComplete="off"
                    spellCheck={false}
                    value={key}
                    placeholder={saved ? '已加密，留空保持不变' : '粘贴服务商密钥'}
                    onChange={(e) => {
                      enter(e.target.value)
                      clearAccount()
                      fail('')
                    }}
                  />
                </label>
              )}
              <div className="key-note">
                <ShieldCheck size={15} />
                <small>
                  {reuse ? '创建独立的加密副本，可分别删除。' : '密钥由系统加密保存在本机。'}
                </small>
              </div>
              {!router && (
                <>
                  <button
                    disabled={reading || !canQuery}
                    className="account-fetch"
                    onClick={() => accountModels()}
                  >
                    {reading ? <RefreshCw /> : <KeyRound />}
                    {reading ? '正在读取…' : '读取账号模型'}
                  </button>
                  <small>
                    {account ? '列表已更新。' : ''}仅向 {hostFor(p) || '所填地址'} 查询列表，不发起推理。
                  </small>
                </>
              )}
              {readIssue && (
                <p className="field-warning" role="status">
                  {readIssue}
                </p>
              )}
              {provider === 'claudeCode' && <p>Claude Code 使用独立 API 密钥和 --bare 模式。</p>}
            </>
          )}
          {sub && (
            <div className="plan-help">
              <ShieldCheck />
              <p>{notes[provider]}</p>
              <small>凭证由官方工具管理，按订阅额度使用。</small>
            </div>
          )}
          {local && (
            <>
              <h2>Ollama</h2>
              <label>
                Ollama 本机端口
                <input
                  type="number"
                  min="1024"
                  max="65535"
                  value={p.localPort ?? 11434}
                  onChange={(e) => {
                    clearAccount()
                    update({ localPort: +e.target.value, model: '' })
                  }}
                />
              </label>
              <button className="account-fetch" disabled={reading} onClick={() => accountModels()}>
                <RefreshCw />
                {reading ? '正在检测…' : '读取本地模型'}
              </button>
              <small>只访问 127.0.0.1，自动过滤远程模型。</small>
              {readIssue && (
                <p className="field-warning" role="status">
                  {readIssue}
                </p>
              )}
            </>
          )}
        </div>
        <div className="service-models">
          {sub ? (
            <div className="subscription-info">
              <Terminal />
              <h3>{services[provider][0]}</h3>
              <p>
                {s.profiles.find((x) => x.provider === provider)
                  ? '已有连接，保存后可使用不同模型或登录设置。'
                  : '将使用官方 CLI 的默认模型。'}
              </p>
              <small>
                {provider === 'codex' ? '可在连接页查询官方额度。' : '无法读取的订阅额度将显示为未知。'}
              </small>
            </div>
          ) : (
            picker
          )}
          {suggesting && profileSchema.shape.model.safeParse(model).success && (
            <button className="bare custom-id" onClick={() => choose(model)}>
              使用自定义 ID「{model}」
            </button>
          )}
          {api && model && !suggesting && (
            <RateCard
              mode={priceMode}
              select={rateMode}
              {...{ original, offer, raw, type }}
              loading={fetching}
            />
          )}
          {api && !custom && (
            <div className="market-sync">
              <div className="picker-title">
                <label title="下载公开目录。不会发送密钥、模型名称或项目内容。">
                  <input
                    type="checkbox"
                    checked={autoSearch}
                    onChange={(e) => automatic(e.target.checked)}
                  />
                  {router ? '自动读取公开价格' : '缺价时自动查 Models.dev'}
                </label>
                <button className="bare" disabled={fetching} onClick={lookup}>
                  {market ? <RefreshCw /> : <Search />}
                  {fetching ? '查询中…' : market ? '重新查询' : '联网补全'}
                </button>
              </div>
              <small role="status">
                {priceIssue ||
                  (market
                    ? '已读取 ' + market.offers.length + ' 条公开价格。'
                    : router
                      ? '从 OpenRouter 读取价格。'
                      : '内置 ' + catalog(provider).length + ' 个常用型号。') +
                    '查询不发送密钥或任务内容。'}
              </small>
            </div>
          )}
          {custom && <p>兼容接口由接入方定价。可读取模型名称，无法确认价格时请按实际套餐设置。</p>}
        </div>
      </fieldset>
      <details
        className="connection-advanced"
        open={advanced}
        onToggle={(e) => expand(e.currentTarget.open)}
      >
        <summary>
          <SlidersHorizontal />
          高级设置{' '}
          <small>
            L{tier} · {p.skills.length} 项职责{!p.enabled && ' · 已停用'}
          </small>
          <ChevronDown />
        </summary>
        <fieldset className="advanced-fields" disabled={saving}>
          <div className="formgrid">
            <label>
              能力等级
              <select
                value={tierOverride ? tier : 'auto'}
                onChange={(e) => {
                  lock(e.target.value !== 'auto')
                  if (e.target.value !== 'auto') update({ tier: +e.target.value as Profile['tier'] })
                }}
              >
                <option value="auto">自动 · L{offer?.tier ?? p.tier}</option>
                <option value="1">L1 · 轻量</option>
                <option value="2">L2 · 均衡</option>
                <option value="3">L3 · 复杂任务</option>
              </select>
            </label>
            {local && (
              <label>
                CPU 线程
                <select
                  value={p.localThreads ?? ''}
                  onChange={(e) => update({ localThreads: Number(e.target.value) || undefined })}
                >
                  <option value="">自动</option>
                  {[1, 2, 4, 6, 8, 12, 16, 24, 32, 48, 64].map((n) => (
                    <option key={n} value={n}>
                      {n} 线程
                    </option>
                  ))}
                </select>
              </label>
            )}
            {sub && provider !== 'zcode' && (
              <label>
                模型 ID
                <input
                  placeholder="留空使用 CLI 默认"
                  value={p.model}
                  onChange={(e) => choose(e.target.value)}
                />
              </label>
            )}
            {(sub || provider === 'claudeCode') && (
              <label>
                官方可执行文件路径
                <input
                  value={p.binary}
                  placeholder="留空自动查找"
                  onChange={(e) => update({ binary: e.target.value })}
                />
              </label>
            )}
            {provider === 'codex' && (
              <label>
                ChatGPT 登录目录
                <select
                  value={p.separateLogin ? 'own' : 'default'}
                  onChange={(e) => update({ separateLogin: e.target.value === 'own' })}
                >
                  <option value="default">复用本机 Codex 登录</option>
                  <option value="own">OmniTeam 独立登录</option>
                </select>
              </label>
            )}
          </div>
          <div className="row checks">
            {skills.map((k) => (
              <label key={k}>
                <input
                  type="checkbox"
                  checked={p.skills.includes(k)}
                  onChange={(e) =>
                    update({
                      skills: e.target.checked ? [...p.skills, k] : p.skills.filter((v) => v !== k),
                    })
                  }
                />
                {labels[k]}
              </label>
            ))}
          </div>
          <label>
            <input
              type="checkbox"
              checked={p.enabled}
              onChange={(e) => update({ enabled: e.target.checked })}
            />
            启用连接
          </label>
        </fieldset>
      </details>
      <div className="save-connection">
        <span role="status" className={problem ? 'field-warning' : ''}>
          {problem ||
            issue ||
            (unpriced ? '待定价 · 暂不参与任务' : api ? '保存不会调用付费模型' : '保存后自动检测连接')}
        </span>
        <button onClick={close} disabled={saving}>
          取消
        </button>
        <button
          className="primary"
          onClick={save}
          disabled={!!issue || saving || (unpriced && fetching)}
        >
          {saving ? '正在保存…' : !issue && unpriced ? '保存待定价连接' : '保存连接'}
        </button>
      </div>
    </div>
  )
}
