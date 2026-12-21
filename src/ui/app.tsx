import { version } from '../../package.json'
import { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { createPortal } from 'react-dom'
import {
  ArrowLeft,
  BookOpen,
  ChevronDown,
  FolderClosed,
  FolderOpen,
  ListRestart,
  ListFilter,
  Menu,
  Moon,
  Network,
  NotebookPen,
  PanelLeftClose,
  PanelLeftOpen,
  PanelTopOpen,
  Plus,
  ShieldCheck,
  Sun,
  UsersRound,
  X,
} from 'lucide-react'
import { previousModels, projectName, referenceFrom, type Snapshot, type RequestSpec } from '../shared'
import { TaskList } from './search'
import { Drafts } from './drafts'
import { Backlog } from './recovery'
import { act, Modal, currentProject, emptySpec, Pill } from './common'
import { Connections, Team } from './settings'
import { Memory } from './memory'
import { Compose } from './compose'
import { RunPage } from './run'
import { Monitor } from './monitor'
import './style.css'
import './live.css'
import './knowledge.css'
import './setup.css'
import './task.css'
import './workspace.css'
import './run.css'

const mini = location.hash === '#monitor'
const settings = [
  ['memory', '项目记忆', BookOpen],
  ['team', '团队角色', UsersRound],
  ['connect', '模型连接', Network],
] as const

function Desktop({ s }: { s: Snapshot }) {
  const [page, go] = useState('work')
  const [modal, open] = useState('')
  const [name, rename] = useState('')
  const validName = projectName.safeParse(name).success
  const [adding, startAdding] = useState(false)
  const [epoch, bump] = useState(0)
  const [drafts] = useState(() => new Drafts())
  const [drawer, expand] = useState(false)
  const [collapsed, fold] = useState(false)
  const [request, focusSearch] = useState(0)
  const [draftFor, stage] = useState<string>()
  const previous = useRef('work')
  const project = currentProject(s)
  const locked = s.busy || !!s.connecting
  const dark = s.theme === 'dark'
  const list = page === 'tasks'
  const work = page === 'work'
  const staging = !!s.run && s.run.id === draftFor
  const composing = work && (!s.run || staging)
  const resume = drafts.read(project.id).draft
  const [switching, wait] = useState(false)
  const show = (key: string) => {
    expand(false)
    if (key !== 'tasks' && key !== 'connect') startAdding(false)
    go(key)
  }
  const browse = () => {
    if (!list) previous.current = page
    show('tasks')
    focusSearch((n) => n + 1)
  }
  const close = () => {
    open('')
    rename('')
  }
  const returnToRun = () => {
    stage(undefined)
    show('work')
    close()
  }
  const navigate = async (run = '', prefill?: RequestSpec, returning = false) => {
    if (switching) return
    if (run && run === s.run?.id) {
      return returnToRun()
    }
    if (returning && staging) return show('work')
    // A second editor can be opened while the scheduler owns the project.
    // Leave the active run and the monitor alone, and never enqueue a launch.
    if (s.busy && s.run && !run && !prefill) {
      if (!returning) drafts.begin(project.id)
      stage(s.run.id)
      bump((n) => n + 1)
      show('work')
      return
    }
    if (locked) return
    wait(true)
    try {
      if (s.run || run) await act('run', run)
      if (!run && !returning) {
        drafts.begin(
          project.id,
          prefill && { spec: prefill, models: s.run ? previousModels(s.run) : undefined },
        )
      }
      bump((n) => n + 1)
      stage(undefined)
      show('work')
      close()
    } finally {
      wait(false)
    }
  }
  const select = async (op: string, data?: string) => {
    if (switching) return
    wait(true)
    try {
      if (op !== 'switch' || data !== project.id) await act(op, data)
      stage(undefined)
      show('work')
      close()
    } finally {
      wait(false)
    }
  }
  useEffect(() => {
    if (s.focus && !document.querySelector('dialog[open]')) returnToRun()
  }, [s.focus?.id])
  useEffect(() => {
    document.querySelector('main')?.scrollTo(0, 0)
  }, [page, s.run?.id, epoch])
  useEffect(() => {
    if (!drawer) return
    const close = document.querySelector<HTMLButtonElement>('nav .rail-toggle')!
    const observer = new ResizeObserver(() => {
      if (!close.offsetWidth) expand(false)
    })
    observer.observe(close)
    close.focus()
    return () => observer.disconnect()
  }, [drawer])
  useEffect(() => {
    function keys(e: KeyboardEvent) {
      if (modal || document.querySelector('dialog[open]') || e.isComposing) return
      if (e.key === 'Escape' && drawer) {
        e.preventDefault()
        expand(false)
        requestAnimationFrame(() =>
          document.querySelector<HTMLButtonElement>('header .rail-toggle')?.focus(),
        )
        return
      }
      if (!e.ctrlKey || e.altKey || e.metaKey || e.repeat) return
      if (e.key.toLowerCase() === 'k') {
        e.preventDefault()
        browse()
      } else if (e.key.toLowerCase() === 'n') {
        e.preventDefault()
        if (!s.connecting) void navigate()
      } else if (e.key.toLowerCase() === 'b' && !/INPUT|TEXTAREA/.test((e.target as Element)?.tagName)) {
        e.preventDefault()
        fold((x) => !x)
      }
    }
    addEventListener('keydown', keys, true)
    return () => removeEventListener('keydown', keys, true)
  })
  return (
    <div
      className={
        'desktop' +
        (drawer ? ' show-rail' : '') +
        (dark ? ' dark' : '') +
        (collapsed ? ' collapsed' : '')
      }
    >
      {drawer && <button className="rail-scrim" aria-label="收起导航" onClick={() => expand(false)} />}
      <nav aria-label="主导航">
        <div className="brand row">
          <img src="./icon.png" alt="" />
          OmniTeam
          <button className="bare icon rail-toggle" aria-label="关闭导航" onClick={() => expand(false)}>
            <X />
          </button>
          <button
            className="bare icon fold-button"
            aria-label="折叠侧栏"
            title="折叠侧栏 · Ctrl B"
            onClick={() => fold(true)}
          >
            <PanelLeftClose />
          </button>
        </div>
        <button
          className="new"
          aria-label="新任务"
          aria-keyshortcuts="Control+N"
          disabled={!!s.connecting || switching}
          title={s.busy ? '先写下一项草稿，不影响当前任务' : '新任务 · Ctrl N'}
          onClick={() => navigate()}
        >
          <Plus />
          新任务<kbd>Ctrl N</kbd>
        </button>
        <div className="navigation">
          <button
            className={list ? 'active' : ''}
            aria-current={list ? 'page' : undefined}
            onClick={browse}
            aria-label="任务列表"
            aria-keyshortcuts="Control+K"
            title="搜索任务 · Ctrl K"
          >
            <ListFilter />
            任务列表<kbd>Ctrl K</kbd>
          </button>
          {!!s.backlog && (
            <button
              className="pending-entry"
              onClick={() => {
                expand(false)
                open('backlog')
              }}
              title="所有项目的待办任务"
              aria-label="待继续与待批准"
            >
              <ListRestart />
              待办任务 <span>{s.backlog}</span>
            </button>
          )}
          {s.run && !work && !s.busy && (
            <button className="return-run" onClick={returnToRun} title={s.run.spec.goal}>
              <Pill run={s.run} />
              <span>{s.run.spec.goal}</span>
            </button>
          )}
          {!composing && resume && (
            <button
              className="return-draft"
              title={resume.spec.goal}
              aria-label="返回草稿"
              onClick={() => (s.run ? navigate('', undefined, true) : show('work'))}
              disabled={!!s.run && !!s.connecting}
            >
              <NotebookPen />
              返回草稿
            </button>
          )}
        </div>
        <div className="project-title row">
          <span className="fill">项目</span>
          <button
            className="bare icon"
            disabled={locked}
            title="新建或打开项目"
            aria-label="新建或打开项目"
            onClick={() => {
              expand(false)
              open('new')
            }}
          >
            <Plus />
          </button>
        </div>
        <div className="projects navigation">
          {s.projects.map((p) => (
            <button
              key={p.id}
              title={p.root}
              aria-label={'切换到 ' + p.name}
              className={p.id === project.id ? 'active' : ''}
              aria-current={p.id === project.id ? 'true' : undefined}
              disabled={p.id !== project.id && (locked || switching)}
              onClick={() => select('switch', p.id)}
            >
              {p.id === project.id ? <FolderOpen /> : <FolderClosed />}
              <span>{p.name}</span>
              {p.id !== project.id && drafts.read(p.id).draft && <i className="dot" title="有草稿" />}
            </button>
          ))}
        </div>
        <div className="navigation rail-settings">
          {settings.map(([key, label, Icon]) => (
            <button
              key={key}
              className={page === key ? 'active' : ''}
              aria-current={page === key ? 'page' : undefined}
              onClick={() => {
                startAdding(false)
                show(key)
              }}
            >
              <Icon />
              {label}
            </button>
          ))}
        </div>
        <div className="sidebar-bottom">
          <ShieldCheck size={16} />
          本地存储 <span>v{version}</span>
          <button
            className="bare icon"
            aria-label={dark ? '浅色模式' : '深色模式'}
            title={dark ? '切换到浅色模式' : '切换到深色模式'}
            onClick={() => act('appearance', dark ? 'light' : 'dark')}
          >
            {dark ? <Sun /> : <Moon />}
          </button>
        </div>
      </nav>
      <header className="row" inert={drawer}>
        <button
          className="bare icon rail-toggle"
          aria-label="展开导航"
          aria-expanded={drawer}
          onClick={() => expand(true)}
        >
          <Menu />
        </button>
        {collapsed && (
          <button
            className="bare icon fold-button"
            aria-label="展开侧栏"
            title="展开侧栏 · Ctrl B"
            onClick={() => fold(false)}
          >
            <PanelLeftOpen />
          </button>
        )}
        {work && s.run && !staging && (
          <button
            className="bare back-tasks"
            aria-label="返回任务列表"
            title="返回任务列表"
            onClick={browse}
          >
            <ArrowLeft />
            <span>任务列表</span>
          </button>
        )}
        {!work && !list && (
          <button
            className="bare home-link"
            aria-label="工作台"
            title="返回工作台"
            onClick={() => show('work')}
          >
            <ArrowLeft />
            <span>工作台</span>
          </button>
        )}
        <button
          disabled={locked}
          className="bare project"
          onClick={() => open('project')}
          title={project.root}
        >
          <FolderOpen />
          <span>{project.name}</span>
          <ChevronDown size={13} />
        </button>
        <div className="fill" />
        {!work && s.run && s.busy && (
          <button
            className="bare active-shortcut"
            aria-label="返回进行中的任务"
            title={s.run.spec.goal}
            onClick={returnToRun}
          >
            <Pill run={s.run} />
            <span>查看进度</span>
          </button>
        )}
        {!composing && (
          <button
            className="bare icon quick-new"
            aria-label="创建新任务"
            title="新任务 · Ctrl N"
            disabled={!!s.connecting}
            onClick={() => navigate()}
          >
            <Plus />
          </button>
        )}
        <button
          className={'bare widget-btn ' + (s.widget ? 'active' : '')}
          aria-label={s.widget ? '收起挂件' : '悬浮挂件'}
          onClick={() => act('widget')}
        >
          <PanelTopOpen />
          <span>{s.widget ? '收起挂件' : '悬浮挂件'}</span>
        </button>
      </header>
      <main key={s.projectId} inert={drawer}>
        <div hidden={page !== 'work'} className="work-view">
          {s.run && !staging ? (
            <RunPage
              s={s}
              key={s.run.id}
              r={s.run}
              onForget={() => drafts.forgetSource(project.id, s.run!.id)}
              reuse={() =>
                navigate('', {
                  ...s.run!.spec,
                  mode: 'guided',
                  budget: 0,
                  reference: undefined,
                  memoryIds: s.run!.spec.smartMemory
                    ? undefined
                    : s.run!.spec.memoryIds?.filter(
                        (id) => !project.notes?.some((n) => n.id === id && n.manual),
                      ),
                })
              }
              follow={() =>
                navigate('', {
                  ...emptySpec,
                  localOnly: s.run!.spec.localOnly,
                  allowFiles: false,
                  useMemory: false,
                  reference: referenceFrom(s.run!),
                })
              }
            />
          ) : (
            <Compose
              s={s}
              key={epoch}
              drafts={drafts}
              returnToRun={returnToRun}
              visible={work}
              config={(direct = false) => {
                startAdding(direct)
                go('connect')
              }}
            />
          )}
        </div>
        <TaskList
          s={s}
          full={list}
          visible={list || composing}
          request={request}
          browse={browse}
          open={navigate}
          close={() => show(previous.current)}
        />
        {(page === 'team' || (list && previous.current === 'team')) && (
          <div hidden={list}>
            <Team s={s} />
          </div>
        )}
        {(page === 'connect' || (list && previous.current === 'connect')) && (
          <div hidden={list}>
            <Connections key={String(adding)} s={s} direct={adding} back={() => show('work')} />
          </div>
        )}
        <div hidden={page !== 'memory'} className="memory-view">
          <Memory s={s} openRun={navigate} />
        </div>
      </main>
      {modal === 'backlog' && <Backlog s={s} close={close} open={(id) => select('openPending', id)} />}
      {modal === 'project' && (
        <Modal name="项目空间" close={close}>
          {s.projects.map((p) => (
            <button
              key={p.id}
              className={'choose-project ' + (p.id === s.projectId ? 'active' : '')}
              onClick={() => select('switch', p.id)}
            >
              <FolderOpen />
              <div className="fill">
                <strong>{p.name}</strong>
                <small>{p.root}</small>
              </div>
            </button>
          ))}
          <div className="row end">
            <button onClick={() => act('reveal')}>在资源管理器中显示</button>
            <button onClick={() => select('open')}>打开目录</button>
            <button className="primary" onClick={() => open('new')}>
              <Plus />
              新建项目
            </button>
          </div>
        </Modal>
      )}
      {modal === 'new' && (
        <Modal name="新建项目" close={close}>
          <label>
            项目名称
            <input
              autoFocus
              onKeyDown={(e) => {
                if (e.key === 'Enter' && validName && !e.nativeEvent.isComposing && !e.repeat)
                  void select('new', name.trim())
              }}
              maxLength={50}
              value={name}
              onChange={(e) => rename(e.target.value)}
              placeholder="例如 社区图书馆"
            />
          </label>
          <p>新项目保存在 OmniTeam 本地数据目录。已有文件可以直接打开所在目录。</p>
          {name.trim() && !validName && <p role="alert">名称仅支持文字、数字、空格、下划线和短横线。</p>}
          <div className="row end">
            <button onClick={() => select('open')} disabled={switching}>
              <FolderOpen />
              打开现有目录
            </button>
            <button
              className="primary"
              disabled={switching || !validName}
              onClick={() => select('new', name.trim())}
            >
              创建项目
            </button>
          </div>
        </Modal>
      )}
    </div>
  )
}
function App() {
  const [state, set] = useState<Snapshot>(),
    [error, show] = useState('')
  useEffect(() => {
    let seq = 0
    const refresh = async () => {
      const n = ++seq
      const s = await window.omni.state()
      if (n === seq) set(s)
    }
    const unsub = window.omni.onChange(refresh)
    const report = (e: PromiseRejectionEvent) => {
      e.preventDefault()
      show(e.reason?.message || '操作失败')
    }
    addEventListener('unhandledrejection', report)
    void refresh()
    return () => {
      unsub()
      removeEventListener('unhandledrejection', report)
    }
  }, [])
  useEffect(() => {
    if (!error) return
    const t = setTimeout(() => show(''), 6000)
    return () => clearTimeout(t)
  }, [error])
  return (
    <>
      {state && (mini ? <Monitor s={state} /> : <Desktop s={state} />)}
      {error &&
        createPortal(
          <div className="toast" role="alert">
            <span>{error}</span>
            <button className="bare icon" onClick={() => show('')}>
              <X />
            </button>
          </div>,
          document.querySelector('dialog[open]') || document.body,
        )}
    </>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
