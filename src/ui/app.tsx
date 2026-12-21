import { version } from '../../package.json'
import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { createPortal } from 'react-dom'
import {
  BookOpen,
  ChevronDown,
  ChevronRight,
  Clock3,
  Menu,
  Moon,
  Sun,
  Search,
  FolderOpen,
  LayoutDashboard,
  ListRestart,
  Network,
  PanelTopOpen,
  Plus,
  ShieldCheck,
  UsersRound,
  X,
} from 'lucide-react'
import { previousModels, referenceFrom, stageNames, type Snapshot, type RequestSpec } from '../shared'
import { TaskSearch } from './search'
import { Backlog } from './recovery'
import { act, Modal, currentProject, emptySpec } from './common'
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

const mini = location.hash === '#monitor'
const pages = [
  ['work', '工作台', LayoutDashboard],
  ['team', '团队角色', UsersRound],
  ['connect', '模型连接', Network],
  ['memory', '项目记忆', BookOpen],
] as const
function Desktop({ s }: { s: Snapshot }) {
  const [page, go] = useState('work'),
    [modal, open] = useState(''),
    [name, rename] = useState('')
  const [prior, setPrior] = useState<string[]>()
  const [fresh, resetTask] = useState(0)
  const [adding, startAdding] = useState(false)
  const [seed, setSeed] = useState<RequestSpec>(),
    [epoch, bump] = useState(0)
  useEffect(() => {
    if (s.focus && !document.querySelector('dialog[open]')) {
      expand(false)
      go('work')
    }
  }, [s.focus?.id])
  const project = currentProject(s)
  const locked = s.busy || !!s.connecting
  const dark = s.theme === 'dark'
  const [drawer, expand] = useState(false)
  const show = (key: string) => {
    expand(false)
    startAdding(false)
    go(key)
  }
  const navigate = async (run = '', prefill?: RequestSpec) => {
    if (!run && !prefill && !s.run) {
      if (page === 'work') resetTask((n) => n + 1)
      show('work')
      open('')
      return
    }
    await act('run', run)
    setPrior(prefill && s.run ? previousModels(s.run) : undefined)
    setSeed(prefill)
    bump((n) => n + 1)
    show('work')
    open('')
  }
  const close = () => {
    open('')
    rename('')
  }
  const select = async (op: string, data?: string) => {
    await act(op, data)
    show('work')
    setPrior(undefined)
    setSeed(undefined)
    bump((n) => n + 1)
    close()
  }
  useEffect(() => {
    function keys(e: KeyboardEvent) {
      if (modal || document.querySelector('dialog[open]') || e.isComposing) return
      if (e.key === 'Escape') expand(false)
      if (!e.ctrlKey || e.altKey || e.metaKey) return
      if (e.key.toLowerCase() === 'k') {
        e.preventDefault()
        expand(false)
        open('search')
      } else if (e.key.toLowerCase() === 'n' && !locked) {
        e.preventDefault()
        void navigate()
      }
    }
    addEventListener('keydown', keys)
    return () => removeEventListener('keydown', keys)
  })
  return (
    <div className={'desktop' + (drawer ? ' show-rail' : '') + (dark ? ' dark' : '')}>
      {drawer && <button className="rail-scrim" aria-label="收起导航" onClick={() => expand(false)} />}
      <nav aria-label="主导航">
        <div className="brand row">
          <img src="./icon.png" alt="" />
          OmniTeam
          <button className="bare icon rail-toggle" aria-label="关闭导航" onClick={() => expand(false)}>
            <X />
          </button>
        </div>
        <button className="new" aria-label="新任务" disabled={locked} onClick={() => navigate()}>
          <Plus />
          新任务<span>Ctrl N</span>
        </button>
        <div className="navigation">
          {pages.map(([key, label, Icon]) => (
            <button
              key={key}
              className={page === key ? 'active' : ''}
              aria-current={page === key ? 'page' : undefined}
              onClick={() => show(key)}
            >
              <Icon />
              {label}
            </button>
          ))}
          {!!s.backlog && (
            <button
              className="pending-entry"
              onClick={() => {
                expand(false)
                open('backlog')
              }}
              aria-label="待继续与待批准"
            >
              <ListRestart />
              待办任务 <span>{s.backlog}</span>
            </button>
          )}
        </div>
        <div className="row recents">
          <Clock3 />
          最近任务
          <div className="fill" />
          <button
            className="bare icon"
            aria-label="搜索历史"
            title="搜索任务  Ctrl K"
            onClick={() => {
              expand(false)
              open('search')
            }}
          >
            <Search />
          </button>
        </div>
        <div className="recentlist">
          {s.history.length ? (
            s.history.slice(0, 30).map((h) => (
              <button
                className={h.id === s.run?.id && page === 'work' ? 'chosen' : ''}
                title={h.spec.goal}
                key={h.id}
                disabled={locked && h.id !== s.run?.id}
                onClick={() => (locked ? show('work') : navigate(h.id))}
              >
                <span className="title">{h.spec.goal}</span>
                <small>
                  <i className={'dot ' + h.stage} />
                  <span>{stageNames[h.stage]}</span>
                  {new Date(h.created).toLocaleDateString('zh-CN', { month: 'short', day: 'numeric' })}
                </small>
              </button>
            ))
          ) : (
            <small>还没有任务记录</small>
          )}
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
      <header className="row">
        <button
          className="bare icon rail-toggle"
          aria-label="展开导航"
          aria-expanded={drawer}
          onClick={() => expand(true)}
        >
          <Menu />
        </button>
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
        <ChevronRight className="crumb" size={13} />
        <span className="crumb">{pages.find((p) => p[0] === page)?.[1]}</span>
        <div className="fill" />
        <button
          className="bare search-trigger"
          aria-label="搜索任务"
          title="搜索任务  Ctrl K"
          onClick={() => open('search')}
        >
          <Search />
          <span>搜索</span>
          <kbd>Ctrl K</kbd>
        </button>
        <i className="header-rule" />
        <button
          className={'bare widget-btn ' + (s.widget ? 'active' : '')}
          aria-label={s.widget ? '收起挂件' : '悬浮挂件'}
          onClick={() => act('widget')}
        >
          <PanelTopOpen />
          <span>{s.widget ? '收起挂件' : '悬浮挂件'}</span>
        </button>
      </header>
      <main key={s.projectId}>
        <div hidden={page !== 'work'} className="work-view">
          {s.run ? (
            <RunPage
              s={s}
              key={s.run.id}
              r={s.run}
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
              seed={seed}
              prior={prior}
              visible={page === 'work'}
              fresh={fresh}
              config={(direct = false) => {
                startAdding(direct)
                go('connect')
              }}
            />
          )}
        </div>
        {page === 'team' && <Team s={s} />}
        {page === 'connect' && (
          <Connections key={String(adding)} s={s} direct={adding} back={() => show('work')} />
        )}
        <div hidden={page !== 'memory'} className="memory-view">
          <Memory s={s} openRun={navigate} />
        </div>
      </main>
      {modal === 'backlog' && <Backlog s={s} close={close} open={(id) => select('openPending', id)} />}
      {modal === 'search' && <TaskSearch s={s} close={close} open={navigate} />}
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
              maxLength={50}
              value={name}
              onChange={(e) => rename(e.target.value)}
              placeholder="例如 社区图书馆"
            />
          </label>
          <p>项目会保存在 OmniTeam 本地数据目录，也可以直接打开现有目录。</p>
          <button className="primary right" disabled={!name.trim()} onClick={() => select('new', name)}>
            创建项目
          </button>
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
