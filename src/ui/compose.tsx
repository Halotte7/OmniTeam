import type { Drafts } from './drafts'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  ArrowUpRight,
  Check,
  ChevronDown,
  BookOpen,
  FileText,
  Layers3,
  Paperclip,
  UsersRound,
  SlidersHorizontal,
  RotateCcw,
  ArrowRight,
  CornerDownRight,
  X,
  ScanSearch,
  ShieldCheck,
  Columns2,
} from 'lucide-react'
import {
  available,
  codexNotFound,
  codexReady,
  codexSignIn,
  needsSeparateLogin,
  channel,
  modelName,
  requestSchema,
  services,
  shareableNotes,
  notesFor,
  type SharedPreview,
  type Profile,
  type RequestSpec,
  type Snapshot,
} from '../shared'
import { Roster, roster } from './roster'
import { MemoryPicker } from './memory'
import { ruleLabel, textRule } from '../core/acceptance'
import { family } from '../core/team'
import { CodexAction } from './codex'
import { act, currentProject, emptySpec, conciseModel, Pill } from './common'
import { TaskPanel } from './task-panel'
import { quickLaunch } from '../core/launch'
import { moneyValue, moneyText } from '../core/money'
import { Budget } from './budget'

const examples = [
  ['整理资料', '请整理我选中的资料，提炼关键结论、依据和仍需核实的问题，按重要性排列。', BookOpen],
  ['对比方案', '请比较方案 A 和方案 B 的成本、效果和风险，先给出建议，再用表格说明理由。', Columns2],
  [
    '检查代码',
    '请检查我选中的代码，按严重程度列出问题。给出文件位置、原因、修复建议和验证方法。',
    ScanSearch,
  ],
] as const

export function Compose({
  s,
  drafts,
  returnToRun,
  config,
  visible,
}: {
  s: Snapshot
  drafts: Drafts
  returnToRun: () => void
  config: (direct?: boolean) => void
  visible: boolean
}) {
  const [initial] = useState(() => drafts.read(s.projectId))
  const prior = initial.draft?.models
  const [spec, set] = useState<RequestSpec>(initial.draft?.spec || emptySpec)
  const rule = textRule(spec)
  const [modal, switchPanel] = useState('')
  const [budget, enterBudget] = useState('')
  const [failure, showFailure] = useState('')
  const [backup, stash] = useState(initial.previous)
  const textarea = useRef<HTMLTextAreaElement>(null)
  const sent = useRef(false)
  const pending = useRef(false)
  const open = (name: string) => {
    if (pending.current) return
    allow(false)
    showFailure('')
    switchPanel((key) => (key === name ? '' : name))
  }
  const [files, load] = useState<{ files: string[]; truncated: boolean }>()
  const [query, filter] = useState('')
  const matches =
    files?.files.filter((path) => path.toLowerCase().includes(query.trim().toLowerCase())) ?? []
  const toggleFile = (path: string) => {
    if (spec.selected.includes(path)) setSpec({ selected: spec.selected.filter((f) => f !== path) })
    else if (spec.selected.length < 30) setSpec({ selected: [...spec.selected, path] })
  }
  const [chosen, choose] = useState<string[] | undefined>(prior)
  const opted = (id: string) => !chosen || chosen.includes(id)
  const [consent, allow] = useState(false)
  const [submitting, submit] = useState(false)
  const [preview, setPreview] = useState<SharedPreview>()
  const [issue, setIssue] = useState('')
  const [revision, reload] = useState(0)
  const project = currentProject(s)
  const notes = shareableNotes(project)
  const selectedNotes = notesFor(project, spec)
  const outdated = spec.useMemory && spec.memoryIds && selectedNotes.length !== spec.memoryIds.length
  const enabled = s.profiles.filter((p) => p.enabled),
    ready = enabled.filter((p) => available(p, s.status[p.id])),
    selected = ready.filter((p) => opted(p.id)),
    effective = selected.filter((p) =>
      spec.localOnly
        ? services[p.provider][1] === 'local'
        : spec.budget > 0 || services[p.provider][1] !== 'api',
    )
  const team = roster(s, effective, spec)
  const codex = enabled.find((p) => p.provider === 'codex')
  const login = codex ? s.status[codex.id] : undefined
  const loggedIn = login === codexReady
  const hasPaid = ready.some((p) => services[p.provider][1] === 'api')
  const budgetOnly = hasPaid && !ready.some((p) => services[p.provider][1] !== 'api')
  const budgetValid =
    !!spec.localOnly || !hasPaid || budget === '' || moneyValue(budget, 'budget') !== undefined
  const limitsValid =
    requestSchema.shape.calls.safeParse(spec.calls).success &&
    requestSchema.shape.parallel.safeParse(spec.parallel).success
  const canContinue =
    !!spec.goal.trim() &&
    !s.connecting &&
    !s.busy &&
    !outdated &&
    effective.length > 0 &&
    budgetValid &&
    limitsValid
  const localMode = !!spec.localOnly
  const setup = !localMode && !ready.length && enabled.length === 1 ? codex : undefined
  const direct =
    setup &&
    (s.connecting === setup.id ||
      login === codexSignIn ||
      login === codexNotFound ||
      (needsSeparateLogin(login) && !setup.separateLogin))
  const hint = setup
    ? s.codexTests?.[setup.id]?.issue || login || '正在检测 Codex…'
    : localMode
      ? '仅限本地已开启，请在模型连接中配置本机 Ollama。'
      : '先添加或启用一个可用模型，配置期间会保留任务草稿。'
  const native = effective.some((p) => ['zcode', 'kimiCode'].includes(p.provider))
  const hasApi = effective.some((p) => services[p.provider][1] === 'api')
  const setSpec = (o: Partial<RequestSpec>) => {
    if (pending.current) return
    showFailure('')
    set((prev) => ({ ...prev, ...o }))
  }
  const changeBudget = (raw: string) => {
    if (pending.current) return
    enterBudget(raw)
    setSpec({ budget: moneyValue(raw, 'budget') ?? 0 })
  }
  const finalSpec = hasApi && !localMode ? spec : { ...spec, budget: 0 }
  const quick = !s.run && quickLaunch(finalSpec, effective, selectedNotes.length)
  const focusGoal = () => {
    requestAnimationFrame(() => {
      const target = textarea.current
      if (!target || target.closest('[hidden]')) return
      target.focus({ preventScroll: true })
      const main = target.closest('main')
      if (main) main.scrollTop = 0
    })
  }
  useEffect(() => {
    if (!visible) {
      switchPanel('')
      allow(false)
      return
    }
    focusGoal()
  }, [visible])
  useLayoutEffect(() => {
    if (!sent.current) drafts.save(s.projectId, { spec, models: chosen })
  }, [s.projectId, drafts, spec, chosen])
  const submitted = () => {
    sent.current = true
    drafts.sent(project.id)
  }
  function example(text: string) {
    editGoal(text)
    focusGoal()
    const part = '方案 A 和方案 B'
    const start = text.indexOf(part)
    if (start !== -1)
      requestAnimationFrame(() => textarea.current?.setSelectionRange(start, start + part.length))
  }
  function editGoal(goal: string) {
    setSpec({ goal })
    if (modal === 'confirm' || modal === 'memory' || modal === 'team') switchPanel('')
  }
  useEffect(() => {
    if (modal !== 'files') return
    filter('')
    load(undefined)
    let stale = false
    void act('files').then(
      (data) => {
        if (!stale) load(data)
      },
      (error) => {
        if (!stale) {
          switchPanel('')
          showFailure(error.message)
        }
      },
    )
    return () => {
      stale = true
    }
  }, [modal])
  // Changing a routing checkbox must not silently accept changes on disk.
  useEffect(() => {
    setPreview(undefined)
    setIssue('')
    if (modal !== 'confirm') return
    let stale = false
    act('previewShared', { project: project.id, spec }).then(
      (data) => {
        if (!stale) setPreview(data)
      },
      (error) => {
        if (!stale) setIssue(error.message)
      },
    )
    return () => {
      stale = true
    }
  }, [modal, project.id, revision])
  const close = () => open('')
  function review() {
    if (!canContinue || !team.ready || pending.current) return
    if (modal === 'confirm') return
    setPreview(undefined)
    open('confirm')
  }
  async function begin() {
    if (!canContinue || !team.ready || pending.current || modal === 'confirm') return
    if (!quick || modal) {
      review()
      return
    }
    pending.current = true
    submit(true)
    showFailure('')
    try {
      await act('quickStart', { project: project.id, spec: finalSpec, model: effective[0] })
      submitted()
    } catch (e) {
      showFailure(e instanceof Error ? e.message : '未能启动任务，请核对本轮设置')
    } finally {
      pending.current = false
      submit(false)
    }
  }
  async function start() {
    if (!preview || pending.current || !canContinue || !team.ready || (native && !consent)) return
    pending.current = true
    submit(true)
    try {
      await act('start', {
        spec: finalSpec,
        project: project.id,
        models: effective.map((p) => p.id),
        consent,
        sharedDigest: preview.digest,
      })
      submitted()
      switchPanel('')
    } catch (error) {
      setPreview(undefined)
      setIssue(error instanceof Error ? error.message : '无法发起任务')
    } finally {
      pending.current = false
      submit(false)
    }
  }
  function flip(p: Profile) {
    if (pending.current) return
    const ids = chosen ?? enabled.map((m) => m.id)
    choose(ids.includes(p.id) ? ids.filter((id) => id !== p.id) : [...ids, p.id])
    allow(false)
  }
  return (
    <div className="compose">
      <div className="intro">
        <div>
          <h1>{spec.reference ? '继续协作' : '新建任务'}</h1>
          {!ready.length && <p role="status">{hint}</p>}
          {backup && !spec.goal && !spec.reference && !spec.selected.length && (
            <button
              className="bare undo-draft"
              onClick={() => {
                drafts.restore(s.projectId)
                set(backup.spec)
                enterBudget('')
                choose(backup.models)
                stash(undefined)
                switchPanel('')
                focusGoal()
              }}
            >
              <RotateCcw />
              恢复上一份草稿
            </button>
          )}
        </div>
        {ready.length > 0 ? (
          <button
            className="connection-state healthy"
            onClick={() => config()}
            title={loggedIn ? login : undefined}
          >
            <i />
            {loggedIn && ready.length === 1 ? login : ready.length + ' 个连接可用'}
            <ArrowRight />
          </button>
        ) : setup && login && !s.connecting ? (
          <button className="connection-state" onClick={() => act('check', setup.id)}>
            <i />
            重新检测
          </button>
        ) : null}
      </div>
      {s.run && (
        <div className="editing-next">
          <button
            className="bare"
            title={s.run.spec.goal}
            onClick={returnToRun}
            aria-label="返回当前任务"
          >
            <Pill run={s.run} />
            <span className="fill">{s.run.spec.goal}</span>
            <strong>
              {s.busy
                ? '查看进度'
                : s.run.stage === 'approval'
                  ? '核对文件'
                  : s.run.stage === 'done'
                    ? '查看结果'
                    : '查看任务'}
            </strong>
            <ArrowRight />
          </button>
          {s.busy && <small>现在可以写下一项草稿。当前任务结束后，由你决定是否启动。</small>}
        </div>
      )}
      <div className="composer" aria-busy={submitting}>
        {spec.reference && (
          <div className="reference row">
            <button className="bare" onClick={() => open('reference')}>
              <CornerDownRight />
              上轮交付 · {spec.reference.text.length} 字符
            </button>
            <button
              className="bare icon"
              aria-label="移除上轮引用"
              onClick={() => setSpec({ reference: undefined })}
            >
              <X />
            </button>
          </div>
        )}
        <textarea
          ref={textarea}
          readOnly={submitting}
          autoFocus
          aria-label="任务目标"
          placeholder={
            spec.reference
              ? '说明下一步要补充、检查或修改的内容…'
              : '写下目标，团队会自动分工、协作并审核结果…'
          }
          value={spec.goal}
          maxLength={6000}
          aria-keyshortcuts="Control+Enter"
          onChange={(e) => editGoal(e.target.value)}
          onKeyDown={(e) => {
            if (
              (e.ctrlKey || e.metaKey) &&
              e.key === 'Enter' &&
              canContinue &&
              !modal &&
              !e.nativeEvent.isComposing &&
              !e.repeat
            ) {
              e.preventDefault()
              void begin()
            }
          }}
        />
        {spec.selected.length > 0 && (
          <div className="selected">
            {spec.selected.map((path) => (
              <button
                key={path}
                aria-label={'移除共享文件 ' + path}
                title={'移除共享文件 ' + path}
                onClick={() => {
                  setSpec({ selected: spec.selected.filter((x) => x !== path) })
                  switchPanel('')
                }}
              >
                <FileText />
                <bdi>{path}</bdi>
                <X size={13} />
              </button>
            ))}
          </div>
        )}
        <div className="row compose-tools">
          <button className="bare" aria-expanded={modal === 'files'} onClick={() => open('files')}>
            <Paperclip />
            共享文件
          </button>
          <button
            className="bare"
            aria-expanded={modal === 'mode' || modal === 'options'}
            onClick={() => open('mode')}
          >
            <ShieldCheck />
            {spec.allowFiles ? (spec.mode === 'auto' ? '全自主' : '半自主') : '只读'}
            <ChevronDown size={13} />
          </button>
          {ready.length > 0 && (
            <button
              className="bare model-pick"
              aria-expanded={modal === 'models'}
              onClick={() => open('models')}
            >
              <Layers3 />
              <span title={effective.map(modelName).join('、')}>
                {effective.length === 1
                  ? conciseModel(modelName(effective[0]))
                  : effective.length
                    ? effective.length + ' 个候选模型'
                    : '选择模型'}
              </span>
              <ChevronDown size={13} />
            </button>
          )}
          <div className="fill" />
          {ready.length > 0 ? (
            <button
              className="primary"
              disabled={
                !canContinue ||
                !team.ready ||
                submitting ||
                modal === 'confirm' ||
                modal === 'team' ||
                modal === 'memory'
              }
              title={quick && !modal ? '直接运行 · Ctrl + Enter' : '在当前页核对 · Ctrl + Enter'}
              aria-label="启动团队"
              aria-description={
                s.busy
                  ? '当前任务结束后可以启动'
                  : quick && !modal
                    ? '直接启动，快捷键 Ctrl Enter'
                    : '先核对权限与共享内容，快捷键 Ctrl Enter'
              }
              onClick={() => void begin()}
            >
              {s.busy
                ? '草稿中'
                : submitting
                  ? '正在启动…'
                  : quick && !modal
                    ? '启动团队'
                    : '核对并启动'}{' '}
              {!s.busy && (
                <>
                  {canContinue && !modal && <kbd aria-hidden="true">Ctrl ↵</kbd>}
                  <ArrowUpRight />
                </>
              )}
            </button>
          ) : setup && direct ? (
            <CodexAction s={s} p={setup} />
          ) : (
            <button className="primary" onClick={() => config(!s.profiles.length)}>
              {s.profiles.length ? '配置连接' : '添加模型'} <ArrowRight />
            </button>
          )}
        </div>
      </div>
      <div className="row summary">
        {effective.length > 0 && (
          <button
            className="bare team-trigger"
            aria-label="调整本轮团队"
            aria-expanded={modal === 'team'}
            onClick={() => open('team')}
            title={'本轮团队 · ' + team.pool.length + ' 个候选角色'}
          >
            <UsersRound />
            {spec.includeAll ? '全员参与' : spec.workers ? '指定团队' : '自动组队'}
            {spec.independentReview ? ' · 独立审核' : ''}
            <ChevronDown size={13} />
          </button>
        )}
        <button
          className="bare"
          onClick={() => open('options')}
          aria-label="运行限制"
          aria-expanded={modal === 'options'}
          title={
            spec.calls +
            ' 次调用上限 · ' +
            spec.parallel +
            ' 项并行 · 单次超时 ' +
            (spec.timeoutMinutes ?? 4) +
            ' 分钟'
          }
        >
          <SlidersHorizontal />
          {spec.calls !== emptySpec.calls ||
          spec.parallel !== emptySpec.parallel ||
          (spec.timeoutMinutes ?? 4) !== 4
            ? spec.calls + ' 次调用 · ' + spec.parallel + ' 项并行'
            : '运行设置'}
          {localMode
            ? ' · 仅限本地'
            : hasPaid
              ? spec.budget
                ? ' · API $' + moneyText(spec.budget)
                : ' · API 关闭'
              : ''}
          <ChevronDown size={13} />
        </button>
        {(notes.length > 0 || outdated) && (
          <button
            className="bare memory-link"
            onClick={() => open('memory')}
            aria-label={
              outdated ? '重新选择记忆' : '记忆 ' + selectedNotes.length + ' / ' + notes.length
            }
          >
            {!outdated && spec.useMemory && spec.smartMemory && '智能'}
            {outdated ? '重新选择记忆' : '记忆 ' + selectedNotes.length + ' / ' + notes.length}
            <ChevronDown size={13} />
          </button>
        )}
        <div className="fill" />

        {spec.goal.length > 5000 && <small>{spec.goal.length.toLocaleString()} / 6,000</small>}
        {quick && canContinue && modal !== 'confirm' && (
          <button
            className="bare review-link"
            onClick={review}
            disabled={!team.ready || modal === 'team' || modal === 'memory'}
            aria-label="核对本轮"
          >
            <ShieldCheck size={14} />
            核对本轮
          </button>
        )}
      </div>

      {!limitsValid && modal !== 'options' && (
        <div className="notice preview-issue" role="alert">
          <span>运行限制超出可选范围。</span>
          <button onClick={() => open('options')}>调整限制</button>
        </div>
      )}
      {failure && (
        <div className="notice preview-issue" role="alert">
          <span>{failure}</span>
          <button onClick={review}>查看并核对</button>
        </div>
      )}
      {rule && !modal && <p className="inline-rule">{ruleLabel(rule)}</p>}
      {!localMode && hasPaid && (budgetOnly || !budgetValid) && !modal && (
        <Budget value={budget} change={changeBudget} />
      )}
      {ready.length > 0 && !effective.length && !(budgetOnly && !spec.budget && !localMode) && (
        <div className="notice">
          {!selected.length
            ? prior
              ? '上轮连接当前不可用，请重新选择本轮模型。'
              : '请至少选择一个本轮可用的模型。'
            : localMode
              ? '仅限本地已开启。请选择已安装的 Ollama 模型。'
              : '使用付费 API 需先设置正数预算。'}{' '}
          {selected.length && !localMode ? (
            <button onClick={() => open('options')}>调整预算</button>
          ) : null}
        </div>
      )}
      {modal === 'team' && (
        <Roster close={close} s={s} models={effective} spec={spec} select={setSpec} />
      )}
      {effective.length > 0 && !team.ready && (
        <p className="notice">
          {spec.independentReview && !team.reviewer
            ? '没有可独立审核的通道，请调整本轮团队或所选模型。'
            : spec.includeAll && !team.allAllowed
              ? spec.consultation
                ? '指定问答需要另外预留 2 次调用，请提高调用上限或减少成员。'
                : '全员参与需要为每位成员、负责人和审核员预留调用次数。'
              : '分工缺少匹配模型。请在「本轮团队」重新选择，或检查连接和预算。'}
        </p>
      )}
      {!modal && !spec.goal && !spec.reference && !s.history.length && ready.length > 0 && (
        <div className="starters row">
          <small>试试</small>
          {examples.map(([name, text, Icon]) => (
            <button key={name} title={text} onClick={() => example(text)}>
              <Icon />
              {name}
            </button>
          ))}
        </div>
      )}
      {modal === 'reference' && spec.reference && (
        <TaskPanel name="上轮交付引用" close={close}>
          <p>只会把以下文字发给本轮授权的模型。长结果仅引用前 5,000 个字符。</p>
          <div className="excerpt">{spec.reference.text}</div>
          <div className="row end">
            <button
              onClick={() => {
                setSpec({ reference: undefined })
                close()
              }}
            >
              移除引用
            </button>
            <button className="primary" onClick={close}>
              保留
            </button>
          </div>
        </TaskPanel>
      )}
      {modal === 'files' && (
        <TaskPanel name="选择共享文件" close={close}>
          <p>仅共享选中的 UTF-8 文本，最多 30 份、共 26,000 字符。覆盖已有文件需你批准。</p>
          <input
            data-focus
            aria-label="按路径筛选"
            placeholder="按路径筛选"
            value={query}
            onChange={(e) => filter(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing && !e.repeat && matches.length === 1) {
                e.preventDefault()
                toggleFile(matches[0])
              }
            }}
          />
          <div className="filelist">
            {!files ? (
              '正在读取…'
            ) : !files.files.length ? (
              '目录内暂无可选文本。可打开其他项目，或先让团队创建文件。'
            ) : !matches.length ? (
              <div className="row">
                <span className="fill">没有匹配的文件</span>
                <button className="bare" onClick={() => filter('')}>
                  清除筛选
                </button>
              </div>
            ) : (
              matches.map((f) => (
                <label className="row" key={f}>
                  <input
                    type="checkbox"
                    checked={spec.selected.includes(f)}
                    disabled={spec.selected.length >= 30 && !spec.selected.includes(f)}
                    onChange={() => toggleFile(f)}
                  />
                  <bdi>{f}</bdi>
                </label>
              ))
            )}
          </div>
          {files?.truncated && <p>仅显示部分目录，请缩小项目范围。</p>}
          <div className="row end">
            {spec.selected.length >= 30 && <small className="fill">已选满 30 份</small>}
            <button disabled={!spec.selected.length} onClick={() => setSpec({ selected: [] })}>
              清空
            </button>
            <button className="primary" onClick={close}>
              确定 · {spec.selected.length}
            </button>
          </div>
        </TaskPanel>
      )}
      {modal === 'memory' && <MemoryPicker p={project} spec={spec} save={setSpec} close={close} />}
      {(modal === 'options' || modal === 'mode') && (
        <TaskPanel name={modal === 'mode' ? '文件权限' : '权限与运行限制'} close={close}>
          <div className={'row modes permission-choices' + (modal === 'mode' ? ' expanded-modes' : '')}>
            {(
              [
                ['read', '只读', '只返回答复，不写入文件。'],
                ['guided', '半自主', '先看改动，由你批准写入。'],
                ['auto', '全自主', '低风险新文本审核后自动写入。代码和覆盖仍需批准。'],
              ] as const
            ).map(([id, label, help]) => {
              const active = spec.allowFiles ? spec.mode === id : id === 'read'
              return (
                <button
                  key={id}
                  aria-label={label}
                  aria-pressed={active}
                  className={active ? 'active' : ''}
                  onClick={() => {
                    setSpec({ allowFiles: id !== 'read', mode: id === 'auto' ? 'auto' : 'guided' })
                    if (modal === 'mode') close()
                  }}
                >
                  <span>
                    {active && <Check />}
                    {label}
                  </span>
                  {modal === 'mode' && <small>{help}</small>}
                </button>
              )
            })}
          </div>
          {modal === 'mode' ? (
            <>
              <div className="row end">
                <button className="bare" onClick={() => open('options')}>
                  更多设置 <ArrowRight />
                </button>
              </div>
            </>
          ) : (
            <>
              <p>
                {!spec.allowFiles
                  ? '本轮只返回结果，不写入文件。'
                  : spec.mode === 'guided'
                    ? '所有改动都需要你批准。'
                    : '仅自动写入审核过的低风险新文本。代码和覆盖仍需审批。'}
              </p>
              {spec.allowFiles && (
                <label>
                  写入子目录
                  <input
                    value={spec.folder}
                    maxLength={180}
                    onChange={(e) => setSpec({ folder: e.target.value })}
                    placeholder="例如 docs，留空表示整个项目"
                  />
                </label>
              )}
              <label className="row">
                <input
                  type="checkbox"
                  checked={spec.useMemory}
                  onChange={(e) =>
                    setSpec({
                      useMemory: e.target.checked,
                      smartMemory: spec.memoryIds?.length ? spec.smartMemory : true,
                      memoryIds: spec.memoryIds?.length ? spec.memoryIds : undefined,
                    })
                  }
                />
                共享已保存的项目记忆
              </label>
              {notes.length > 0 && (
                <button className="bare memory-link" onClick={() => open('memory')}>
                  选择共享条目 · {selectedNotes.length} / {notes.length}
                </button>
              )}
              <div className="formgrid">
                <label>
                  最多并行任务
                  <input
                    type="number"
                    min="1"
                    max="4"
                    value={spec.parallel || ''}
                    onChange={(e) => setSpec({ parallel: +e.target.value })}
                  />
                </label>
                <label>
                  调用上限（含重试）
                  <input
                    type="number"
                    min="3"
                    max="40"
                    value={spec.calls || ''}
                    onChange={(e) => setSpec({ calls: +e.target.value })}
                  />
                </label>
              </div>
              {!limitsValid && (
                <p className="notice" role="alert">
                  并行任务数可填 1 至 4，调用上限可填 3 至 40。请使用整数。
                </p>
              )}
              <label>
                单次模型调用超时
                <select
                  value={spec.timeoutMinutes ?? 4}
                  onChange={(e) =>
                    setSpec({ timeoutMinutes: Number(e.target.value) as RequestSpec['timeoutMinutes'] })
                  }
                >
                  <option value="4">4 分钟（默认）</option>
                  <option value="10">10 分钟</option>
                  <option value="20">20 分钟</option>
                </select>
              </label>
              {hasPaid && !localMode && <Budget value={budget} change={changeBudget} />}
              <div className="row end">
                <button className="primary" disabled={!budgetValid || !limitsValid} onClick={close}>
                  完成
                </button>
              </div>
            </>
          )}
        </TaskPanel>
      )}
      {(modal === 'models' || modal === 'confirm') && (
        <TaskPanel name={modal === 'confirm' ? '确认本轮授权' : '本轮候选模型'} close={close}>
          <div className={modal === 'confirm' ? 'auth-columns' : 'model-scope'}>
            {modal === 'confirm' && (
              <div className="auth-project">
                <h3>
                  <FileText size={16} />
                  {project.name}
                </h3>
                <p className="wrap auth-goal">{spec.goal.trim()}</p>
                {spec.reference && (
                  <details>
                    <summary>共享上轮交付 · {spec.reference.text.length} 字符</summary>
                    <div className="excerpt">{spec.reference.text}</div>
                  </details>
                )}
                {spec.workers && (
                  <p>
                    {spec.includeAll ? '全员参与' : '候选成员'}　
                    {team.pool.map((r) => r.name).join('、')}
                  </p>
                )}
                <p>
                  {!spec.consultation && (
                    <span className="consult-summary">
                      {spec.dialogueRounds === 0 || spec.calls < 5
                        ? '本轮不安排自主问答'
                        : '按需协商 · 每项最多 ' + (spec.dialogueRounds ?? 3) + ' 轮，计入总调用上限'}
                    </span>
                  )}
                  {spec.consultation && (
                    <span className="consult-summary">
                      指定问答　{team.pool.find((r) => r.id === spec.consultation?.from)?.name} →{' '}
                      {team.pool.find((r) => r.id === spec.consultation?.to)?.name} · 至少增加 2 次调用
                    </span>
                  )}
                  共享 {spec.selected.length} 个文件{preview?.memory ? '及项目记忆' : ''}。
                  {spec.allowFiles
                    ? spec.mode === 'auto'
                      ? '低风险新文本可自动写入'
                      : '所有改动需你批准'
                    : '只读，不写入文件'}
                  。{spec.folder && spec.allowFiles ? '限定目录 ' + spec.folder + '/。' : ''}
                </p>
                {rule && <p className="consult-summary">{ruleLabel(rule)}</p>}
                {preview && (preview.memory || preview.files.length > 0) && (
                  <SharedContent preview={preview} />
                )}
              </div>
            )}
            <div className="auth-routing">
              {modal === 'confirm' && (
                <h3>
                  <Layers3 size={16} />
                  本轮模型 · 已选 {effective.length} 个
                </h3>
              )}
              {modal === 'models' && hasPaid && !localMode && (
                <Budget value={budget} change={changeBudget} />
              )}
              {(localMode || ready.some((p) => p.provider === 'ollama')) && (
                <label className="row">
                  <input
                    type="checkbox"
                    checked={localMode}
                    onChange={(e) => {
                      if (e.target.checked) changeBudget('')
                      setSpec({ localOnly: e.target.checked })
                      allow(false)
                    }}
                  />
                  仅限本地，停用外部连接
                </label>
              )}
              <p>
                {localMode
                  ? '仅使用本机 Ollama。请确认守护进程受信任且已关闭云端功能。'
                  : '勾选的模型及备选模型可接收目标、共享内容和团队回复。'}
              </p>
              {spec.independentReview && (
                <p className={team.reviewer ? 'scope-review' : 'notice'}>
                  {team.reviewer
                    ? team.reviewer + ' 独立审核，其他服务商负责规划和起草。'
                    : '跨服务商审核需要两组不同的可用连接。请调整本轮团队。'}
                </p>
              )}
              {prior && <small>已保留所选连接范围。新增连接需要在这里勾选。</small>}
              {!!spec.assignments?.length && (
                <div className="pin-summary">
                  <strong>本轮指定模型</strong>
                  {spec.assignments.map((a) => {
                    const model = effective.find((m) => m.id === a.model)
                    return (
                      <div className="row" key={a.role}>
                        <span>{s.roles.find((r) => r.id === a.role)?.name || '角色不可用'}</span>
                        <span>{model ? modelName(model) : '不可用，请重新选择'}</span>
                      </div>
                    )
                  })}
                </div>
              )}
              {(modal === 'confirm' ? ready : enabled).map((p) => (
                <label key={p.id} className="row modelline">
                  <input
                    type="checkbox"
                    disabled={
                      !available(p, s.status[p.id]) ||
                      (localMode && services[p.provider][1] !== 'local') ||
                      (services[p.provider][1] === 'api' && !spec.budget)
                    }
                    checked={effective.some((x) => x.id === p.id)}
                    onChange={() => flip(p)}
                  />
                  <div className="fill">
                    <strong>{modelName(p)}</strong>
                    <small>
                      {spec.independentReview && effective.some((x) => x.id === p.id)
                        ? (!family(p.provider)
                            ? '无法核实，本轮不参与'
                            : family(p.provider) === team.reviewer
                              ? '仅审核'
                              : '规划与起草') + ' · '
                        : ''}
                      {p.endpoint || s.status[p.id] || channel[services[p.provider][1]]}
                    </small>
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
                {spec.calls} 次调用上限，{spec.parallel} 个并行任务，单次超时 {spec.timeoutMinutes ?? 4}{' '}
                分钟。
                {hasApi && spec.budget
                  ? 'API 预算 $' + moneyText(spec.budget) + '，按模型单价估算。'
                  : '不使用付费 API。'}
              </p>
              {modal === 'confirm' && !team.ready && (
                <p className="notice">
                  请选择可用的连接，确保负责人、审核员和至少一名执行成员均有匹配模型。
                </p>
              )}
            </div>
          </div>
          {modal === 'confirm' && issue && (
            <div className="notice preview-issue" role="alert">
              <span>{issue}</span>
              <button onClick={() => reload((n) => n + 1)}>重新预览</button>
            </div>
          )}
          <div className="row end">
            {modal === 'models' && (
              <button className="bare" onClick={() => config(true)}>
                添加模型
              </button>
            )}
            <button onClick={() => open('options')}>调整限制</button>
            {modal === 'confirm' ? (
              <button
                className="primary"
                disabled={!preview || !team.ready || !canContinue || submitting || (native && !consent)}
                onClick={start}
              >
                确认并运行
              </button>
            ) : (
              <button className="primary" disabled={!budgetValid} onClick={close}>
                完成
              </button>
            )}
          </div>
        </TaskPanel>
      )}
    </div>
  )
}

export function SharedContent({ preview }: { preview: SharedPreview }) {
  const { memory, files } = preview
  const count = files.reduce((n, f) => n + f.content.length, memory.length)
  return (
    <details className="shared-content">
      <summary>预览共享内容 · {count.toLocaleString()} 字符</summary>
      <small>派发前会重新核对。若内容变化，本轮不会启动。</small>
      {memory && (
        <section>
          <strong>项目记忆</strong>
          <div className="excerpt" dir="auto">
            {memory}
          </div>
        </section>
      )}
      {files.map((f) => (
        <section key={f.path}>
          <strong>
            <bdi>{f.path}</bdi>
          </strong>
          <div className="excerpt" dir="auto">
            {f.content || <i>空文件</i>}
          </div>
        </section>
      ))}
    </details>
  )
}
