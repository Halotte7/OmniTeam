import { useEffect, useState } from 'react'
import {
  ArrowUpRight,
  Check,
  ChevronDown,
  FilePlus2,
  FileText,
  Layers3,
  Paperclip,
  Plus,
  RadioTower,
  ScanSearch,
  ShieldCheck,
  SlidersHorizontal,
  Workflow,
} from 'lucide-react'
import {
  available,
  channel,
  modelName,
  services,
  type Profile,
  type RequestSpec,
  type Snapshot,
} from '../shared'
import { act, Avatar, currentProject, emptySpec, Modal } from './common'

const examples = [
  [
    '并行创作',
    '为社区图书馆准备两份中文文案。请分成两个互不依赖的并行任务。Designer 在 welcome.md 写一句欢迎语，Analyst 在 hours.txt 写开放时间，周二至周日 9:00 至 17:00，周一闭馆。审核后交付这两个文件。',
    FilePlus2,
  ],
  [
    '代码审查',
    '请分析我选中的代码文件，分别检查逻辑正确性与可维护性，按严重程度列出问题、证据和修复建议。只在回复中给出报告。',
    ScanSearch,
  ],
  [
    '技术方案',
    '为一个离线优先的个人读书笔记工具设计技术方案。让架构师与设计师分别拟定数据结构和交互流程，合并为一份简明的方案 design.md。',
    Workflow,
  ],
] as const

function Diagram({ s }: { s: Snapshot }) {
  const roles = s.roles.filter((r) => r.enabled && r.id !== 'leader' && r.id !== 'reviewer')
  const branches = roles.slice(0, 5)
  return (
    <div className="blueprint" aria-label="角色池与协作流程">
      <svg className="wires" viewBox="0 0 700 150" preserveAspectRatio="none" aria-hidden>
        {branches.map((r, i) => {
          const x = 350 + (i - (branches.length - 1) / 2) * 62,
            y = i % 2 === 0 ? 89 : 46
          return (
            <path
              key={r.id}
              d={
                'M 95 72 C 166 72 ' +
                (x - 66) +
                ' ' +
                y +
                ' ' +
                x +
                ' ' +
                y +
                ' C ' +
                (x + 66) +
                ' ' +
                y +
                ' 534 72 605 72'
              }
            />
          )
        })}
      </svg>
      <div className="endpoint">
        <Avatar id="leader" size={44} />
        <strong>Team Leader</strong>
        <small>拆解目标</small>
      </div>
      <div className="branch">
        {branches.map((r, i) => (
          <div
            className={'node ' + (i % 2 === 0 ? 'low' : 'high')}
            key={r.id}
            title={r.name + ' · ' + r.duty}
          >
            <Avatar id={r.id} size={42} />
          </div>
        ))}
      </div>
      <div className="endpoint">
        <Avatar id="reviewer" size={44} />
        <strong>Reviewer</strong>
        <small>交叉审核</small>
      </div>
    </div>
  )
}
export function Compose({ s, seed, config }: { s: Snapshot; seed?: RequestSpec; config: () => void }) {
  const [spec, set] = useState<RequestSpec>(seed || emptySpec)
  const [modal, open] = useState('')
  const [files, load] = useState<{ files: string[]; truncated: boolean }>()
  const [query, filter] = useState('')
  const [muted, mute] = useState<string[]>([])
  const [consent, allow] = useState(false)
  const [submitting, submit] = useState(false)
  const project = currentProject(s)
  const enabled = s.profiles.filter((p) => p.enabled),
    ready = enabled.filter((p) => available(p, s.status[p.id])),
    selected = ready.filter((p) => !muted.includes(p.id)),
    effective = selected.filter((p) =>
      spec.localOnly
        ? services[p.provider][1] === 'local'
        : spec.budget > 0 || services[p.provider][1] !== 'api',
    )
  const localMode = !!spec.localOnly
  const native = effective.some((p) => ['zcode', 'kimiCode'].includes(p.provider))
  const hasApi = effective.some((p) => services[p.provider][1] === 'api')
  const setSpec = (o: Partial<RequestSpec>) => set((prev) => ({ ...prev, ...o }))
  useEffect(() => {
    if (modal === 'files') void act('files').then(load)
  }, [modal])
  const close = () => open('')
  async function start() {
    submit(true)
    try {
      await act('start', {
        spec: localMode ? { ...spec, budget: 0 } : spec,
        project: project.id,
        models: effective.map((p) => p.id),
        consent,
      })
      close()
    } finally {
      submit(false)
    }
  }
  function flip(p: Profile) {
    mute(muted.includes(p.id) ? muted.filter((i) => i !== p.id) : [...muted, p.id])
    allow(false)
  }
  return (
    <div className="compose">
      <div className="intro">
        <div>
          <h1>发起团队任务</h1>
          <p>选定目标与共享范围，负责人将自动组队、分工并安排审核。</p>
        </div>
        <button className="subtle" onClick={config}>
          <RadioTower /> {ready.length} 个候选连接
        </button>
      </div>
      <Diagram s={s} />
      <div className="composer">
        <textarea
          autoFocus
          aria-label="任务目标"
          placeholder="描述你希望团队交付的成果、文件和验收条件…"
          value={spec.goal}
          maxLength={6000}
          onChange={(e) => setSpec({ goal: e.target.value })}
          onKeyDown={(e) => {
            if (e.ctrlKey && e.key === 'Enter' && spec.goal.trim()) open('confirm')
          }}
        />
        {spec.selected.length > 0 && (
          <div className="selected">
            {spec.selected.map((path) => (
              <button
                key={path}
                onClick={() => setSpec({ selected: spec.selected.filter((x) => x !== path) })}
              >
                <FileText />
                {path} ×
              </button>
            ))}
          </div>
        )}
        <div className="row compose-tools">
          <button className="bare" onClick={() => open('files')}>
            <Paperclip />
            共享文件
          </button>
          <button className="bare" onClick={() => open('options')}>
            <ShieldCheck />
            {spec.allowFiles ? (spec.mode === 'auto' ? '全自主' : '半自主') : '只读'}
            <ChevronDown size={13} />
          </button>
          <button className="bare" onClick={() => open('options')}>
            <SlidersHorizontal />
            运行限制
          </button>
          <div className="fill" />
          <button className="primary" disabled={!spec.goal.trim()} onClick={() => open('confirm')}>
            启动团队 <ArrowUpRight />
          </button>
        </div>
      </div>
      <div className="row summary">
        <button className="bare" onClick={() => open('models')}>
          <Layers3 />
          {effective.length === 1 ? modelName(effective[0]) : effective.length + ' 个候选模型'}{' '}
          <ChevronDown size={13} />
        </button>
        <span>{spec.calls} 次调用上限</span>
        <span>{localMode ? '仅限本地' : spec.budget ? 'API $' + spec.budget : 'API 关闭'}</span>
        {spec.useMemory && project.memory && <span>共享记忆</span>}
      </div>
      {!effective.length && (
        <div className="notice">
          {localMode
            ? '仅限本地已开启。请选择已安装的 Ollama 模型。'
            : enabled.length && ready.length === 0
              ? '连接尚未就绪。请检查登录或重新检测。'
              : '暂无可用模型。使用付费 API 时需设置正数预算。'}{' '}
          <button onClick={config}>配置连接</button>
        </div>
      )}
      <div className="examples">
        <h3>从示例开始</h3>
        {examples.map(([name, text, Icon], i) => (
          <button
            key={name}
            className="example"
            onClick={() => setSpec({ goal: text, allowFiles: i !== 1 })}
          >
            <Icon />
            <strong>{name}</strong>
            <span>{text}</span>
            <Plus />
          </button>
        ))}
      </div>
      {modal === 'files' && (
        <Modal name="选择共享文件" close={close}>
          <p>仅选中的 UTF-8 文本会发送给候选模型，并允许提出覆盖申请。最多 30 份，共 26,000 字符。</p>
          <input placeholder="按路径筛选" value={query} onChange={(e) => filter(e.target.value)} />
          <div className="filelist">
            {!files
              ? '正在读取…'
              : !files.files.length
                ? '目录内暂无可选文本。可打开其他项目，或先让团队创建文件。'
                : files.files
                    .filter((f) => f.toLowerCase().includes(query.toLowerCase()))
                    .map((f) => (
                      <label className="row" key={f}>
                        <input
                          type="checkbox"
                          checked={spec.selected.includes(f)}
                          onChange={(e) =>
                            setSpec({
                              selected: e.target.checked
                                ? [...spec.selected, f]
                                : spec.selected.filter((x) => x !== f),
                            })
                          }
                        />
                        {f}
                      </label>
                    ))}
          </div>
          {files?.truncated && <p>仅显示部分目录，请缩小项目范围。</p>}
          <div className="row end">
            <button onClick={() => setSpec({ selected: [] })}>清空</button>
            <button className="primary" onClick={close}>
              确定 · {spec.selected.length}
            </button>
          </div>
        </Modal>
      )}
      {modal === 'options' && (
        <Modal name="权限与运行限制" close={close}>
          <label className="row">
            <input
              type="checkbox"
              checked={spec.allowFiles}
              onChange={(e) => setSpec({ allowFiles: e.target.checked })}
            />
            允许提出文件改动
          </label>
          {spec.allowFiles && (
            <>
              <div className="row modes">
                {(['guided', 'auto'] as const).map((m) => (
                  <button
                    key={m}
                    className={spec.mode === m ? 'active' : ''}
                    onClick={() => setSpec({ mode: m })}
                  >
                    {spec.mode === m && <Check />}
                    {m === 'guided' ? '半自主' : '全自主'}
                  </button>
                ))}
              </div>
              <p>
                {spec.mode === 'guided'
                  ? '每次写入前都需要你确认。'
                  : '仅自动写入经过审核的低风险新文本。代码、覆盖和其他高风险改动仍需审批。'}
              </p>
              <label>
                写入子目录
                <input
                  value={spec.folder}
                  onChange={(e) => setSpec({ folder: e.target.value })}
                  placeholder="例如 docs，留空表示整个项目"
                />
              </label>
            </>
          )}
          <label className="row">
            <input
              type="checkbox"
              checked={spec.useMemory}
              onChange={(e) => setSpec({ useMemory: e.target.checked })}
            />
            共享已保存的项目记忆
          </label>
          <div className="formgrid">
            <label>
              最多并行任务
              <input
                type="number"
                min="1"
                max="4"
                value={spec.parallel}
                onChange={(e) => setSpec({ parallel: +e.target.value })}
              />
            </label>
            <label>
              调用上限（含重试）
              <input
                type="number"
                min="3"
                max="40"
                value={spec.calls}
                onChange={(e) => setSpec({ calls: +e.target.value })}
              />
            </label>
          </div>
          <label>
            本轮 API 预算（美元）
            <input
              type="number"
              min="0"
              max="10000"
              step="0.1"
              value={spec.budget}
              onChange={(e) => setSpec({ budget: +e.target.value })}
            />
          </label>
          <p>
            0 禁用付费
            API。按你填写的单价预留并核算，实际账单以厂商为准。订阅和本地运行仅受次数上限约束。
          </p>
          <button className="primary right" onClick={close}>
            完成
          </button>
        </Modal>
      )}
      {(modal === 'models' || modal === 'confirm') && (
        <Modal name={modal === 'confirm' ? '确认本轮授权' : '本轮候选模型'} close={close}>
          {modal === 'confirm' && (
            <>
              <h3>{project.name}</h3>
              <p className="wrap">{spec.goal}</p>
              <p>
                共享 {spec.selected.length} 个文件{spec.useMemory && project.memory ? '及项目记忆' : ''}
                。
                {spec.allowFiles
                  ? spec.mode === 'auto'
                    ? '低风险新文本可自动写入'
                    : '所有改动需你批准'
                  : '只读，不写入文件'}
                。{spec.folder && spec.allowFiles ? '限定目录 ' + spec.folder + '/。' : ''}
              </p>
            </>
          )}
          <label className="row">
            <input
              type="checkbox"
              checked={localMode}
              onChange={(e) => {
                setSpec({ localOnly: e.target.checked })
                allow(false)
              }}
            />
            仅限本地，关闭本轮所有外部 API 和订阅工具
          </label>
          <p>
            {localMode
              ? '仅使用本机 Ollama。请确认守护进程受信任且已关闭云端功能。'
              : '任务内容、所选文件和团队回复会按需发送给勾选的模型，包括失败后的备选模型。'}
          </p>
          {enabled.map((p) => (
            <label key={p.id} className="row modelline">
              <input
                type="checkbox"
                disabled={
                  !available(p, s.status[p.id]) || (localMode && services[p.provider][1] !== 'local')
                }
                checked={
                  (!localMode || services[p.provider][1] === 'local') &&
                  available(p, s.status[p.id]) &&
                  !muted.includes(p.id)
                }
                onChange={() => flip(p)}
              />
              <div className="fill">
                <strong>{modelName(p)}</strong>
                <small>{p.endpoint || s.status[p.id] || channel[services[p.provider][1]]}</small>
              </div>
              {localMode && services[p.provider][1] !== 'local'
                ? '已隔离'
                : !available(p, s.status[p.id])
                  ? '不可用'
                  : services[p.provider][1] === 'api' && !spec.budget
                    ? '预算已关闭'
                    : 'L' + p.tier}
            </label>
          ))}
          {native && (
            <label className="row notice">
              <input type="checkbox" checked={consent} onChange={(e) => allow(e.target.checked)} />
              我已确认 Kimi Code / Zcode 使用订阅账户，并信任本机 CLI
              配置及扩展。额度无法读取，提示词可能出现在本机进程参数中。
            </label>
          )}
          <p>
            {spec.calls} 次调用上限，{spec.parallel} 个并行任务。
            {hasApi && spec.budget ? 'API 预算 $' + spec.budget + '，为估算控制。' : '不使用付费 API。'}
          </p>
          <div className="row end">
            <button onClick={() => open('options')}>调整限制</button>
            {modal === 'confirm' ? (
              <button
                className="primary"
                disabled={!effective.length || submitting || (native && !consent)}
                onClick={start}
              >
                确认并运行
              </button>
            ) : (
              <button className="primary" onClick={close}>
                完成
              </button>
            )}
          </div>
        </Modal>
      )}
    </div>
  )
}
