import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { createPortal } from 'react-dom'
import {
  BookOpen,
  ChevronDown,
  ChevronRight,
  Clock3,
  FolderOpen,
  LayoutDashboard,
  Network,
  PanelTopOpen,
  Plus,
  ShieldCheck,
  UsersRound,
  X,
} from 'lucide-react'
import { stageNames, type Snapshot, type RequestSpec } from '../shared'
import { act, Modal, currentProject } from './common'
import { Connections, Memory, Team } from './settings'
import { Compose } from './compose'
import { RunPage, Monitor } from './run'
import './style.css'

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
  const [seed, setSeed] = useState<RequestSpec>(),
    [epoch, bump] = useState(0)
  const project = currentProject(s)
  const navigate = async (run = '', prefill?: RequestSpec) => {
    await act('run', run)
    setSeed(prefill)
    bump((n) => n + 1)
    go('work')
  }
  const close = () => {
    open('')
    rename('')
  }
  const select = async (op: string, data?: string) => {
    await act(op, data)
    go('work')
    setSeed(undefined)
    close()
  }
  useEffect(() => {
    function keys(e: KeyboardEvent) {
      if (e.ctrlKey && e.key === 'n' && !s.busy && !modal && !document.querySelector('dialog[open]')) {
        e.preventDefault()
        void navigate()
      }
    }
    addEventListener('keydown', keys)
    return () => removeEventListener('keydown', keys)
  })
  return (
    <div className="desktop">
      <nav>
        <div className="brand row">
          <img src="./icon.png" />
          OmniTeam
        </div>
        <button className="new" disabled={s.busy} onClick={() => navigate()}>
          <Plus />
          新任务<span>Ctrl N</span>
        </button>
        <div className="navigation">
          {pages.map(([key, label, Icon]) => (
            <button key={key} className={page === key ? 'active' : ''} onClick={() => go(key)}>
              <Icon />
              {label}
            </button>
          ))}
        </div>
        <div className="row recents">
          <Clock3 />
          最近任务
        </div>
        <div className="recentlist">
          {s.history.length ? (
            s.history.map((h) => (
              <button
                className={h.id === s.run?.id && page === 'work' ? 'chosen' : ''}
                title={h.spec.goal}
                key={h.id}
                disabled={s.busy && h.id !== s.run?.id}
                onClick={() => (s.busy ? go('work') : navigate(h.id))}
              >
                <span className="title">{h.spec.goal}</span>
                <small>
                  <i className={'dot ' + h.stage} />
                  {stageNames[h.stage]}　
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
          本地存储 <span>v0.1.0</span>
        </div>
      </nav>
      <header className="row">
        <button
          disabled={s.busy}
          className="bare project"
          onClick={() => open('project')}
          title={project.root}
        >
          <FolderOpen />
          {project.name}
          <ChevronDown size={13} />
        </button>
        <ChevronRight size={13} />
        <span>{pages.find((p) => p[0] === page)?.[1]}</span>
        <div className="fill" />
        <button
          className={'bare widget-btn ' + (s.widget ? 'active' : '')}
          onClick={() => act('widget')}
        >
          <PanelTopOpen />
          {s.widget ? '收起挂件' : '悬浮挂件'}
        </button>
      </header>
      <main key={s.projectId}>
        <div hidden={page !== 'work'} className="work-view">
          {s.run ? (
            <RunPage key={s.run.id} r={s.run} reuse={() => navigate('', s.run?.spec)} />
          ) : (
            <Compose s={s} key={epoch} seed={seed} config={() => go('connect')} />
          )}
        </div>
        {page === 'team' && <Team s={s} />}
        {page === 'connect' && <Connections s={s} />}
        {page === 'memory' && <Memory s={s} />}
      </main>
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
