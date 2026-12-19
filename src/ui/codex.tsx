import { useState } from 'react'
import {
  ArrowUpRight,
  CheckCircle2,
  Fingerprint,
  LoaderCircle,
  Play,
  ShieldAlert,
  Terminal,
  X,
} from 'lucide-react'
import {
  codexApi,
  codexHomeInvalid,
  codexReady,
  codexNotFound,
  codexSignIn,
  needsSeparateLogin,
  type Profile,
  type Snapshot,
} from '../shared'
import { act, Copy, Modal } from './common'

export function CodexAction({ s, p }: { s: Snapshot; p: Profile }) {
  const [confirm, set] = useState<'test' | 'separate' | 'setup' | ''>('')
  const status = s.status[p.id]
  const disabled = s.busy || !!s.connecting
  if (s.connecting === p.id)
    return (
      <button onClick={() => act('cancelConnect', p.id)}>
        <X />
        取消
      </button>
    )
  const close = () => set('')
  const test = confirm === 'test'
  const action = async () => {
    await act(test ? 'testCodex' : 'separateLogin', { id: p.id, consent: true })
    close()
  }
  return (
    <>
      {status === codexReady && p.enabled ? (
        <>
          <button
            disabled={disabled}
            title="通过官方 Codex 查询，不发起模型调用"
            onClick={() => act('codexLimits', p.id)}
          >
            查询额度
          </button>
          <button disabled={disabled} onClick={() => set('test')}>
            <Play />
            试运行
          </button>
        </>
      ) : status === codexNotFound ? (
        <button className="primary" onClick={() => set('setup')}>
          <Terminal />
          安装说明
        </button>
      ) : needsSeparateLogin(status) && !p.separateLogin ? (
        <button className="primary" onClick={() => set('separate')} disabled={disabled}>
          <Fingerprint />
          独立登录
        </button>
      ) : status === codexSignIn ? (
        <button className="primary" disabled={disabled} onClick={() => act('login', p.id)}>
          登录 ChatGPT <ArrowUpRight />
        </button>
      ) : null}
      {confirm === 'setup' ? (
        <Modal name="安装官方 Codex CLI" close={close}>
          <p>
            在 Windows
            终端中使用官方安装方式。安装完成后，回到这里点「重新检测」。如果仍未找到，请在「编辑」中填写
            codex.exe 的完整路径。
          </p>
          <div className="copyline">
            <code>https://developers.openai.com/codex/cli/</code>
            <Copy text="https://developers.openai.com/codex/cli/" label="复制官网链接" />
          </div>
          <p>已安装 Node.js 和 npm 时，也可以在终端运行以下命令。</p>
          <div className="copyline">
            <code>npm install -g @openai/codex</code>
            <Copy text="npm install -g @openai/codex" label="复制命令" />
          </div>
        </Modal>
      ) : (
        confirm && (
          <Modal name={test ? '验证 Codex 订阅执行' : '为 OmniTeam 单独登录 ChatGPT'} close={close}>
            {test ? (
              <>
                <p>
                  使用当前连接发起一次真实 Codex
                  调用，会消耗订阅用量。只要求模型回复固定校验词，不附带目标、文件或记忆。
                </p>
                <p>这一步验证当前模型能否完成任务。随时可以取消，已发出的请求仍可能计入用量。</p>
              </>
            ) : (
              <>
                <p>
                  {status === codexApi ? '当前官方 CLI 使用 API Key。' : status + '。'}
                  OmniTeam 会为这条连接准备独立的本机目录，并调用官方 Codex 登录。
                </p>
                <p>
                  如果该目录已有 ChatGPT 登录，会使用其中的账号。否则，请在官方页面选择 ChatGPT
                  并完成登录。原有 CLI 设置与账号保持不变。
                </p>
                <p>成功后在「编辑」中可以切回默认登录。登录本身不会发送任务。</p>
              </>
            )}
            <div className="row end">
              <button onClick={close}>取消</button>
              <button className="primary" disabled={disabled} onClick={action}>
                {test ? '发送一次验证' : '继续官方登录'}
              </button>
            </div>
          </Modal>
        )
      )}
    </>
  )
}

export function CodexNote({ s, p }: { s: Snapshot; p: Profile }) {
  const note = s.codexTests?.[p.id]
  const status = s.status[p.id]
  if (s.connecting === p.id)
    return (
      <div className="checknote" role="status">
        <LoaderCircle className="spin" />
        {status}
      </div>
    )
  if (s.limitsIssue?.[p.id])
    return (
      <div className="checknote problem" role="status">
        <ShieldAlert />
        {s.limitsIssue[p.id]}
      </div>
    )
  if (note?.ok && status === codexReady)
    return (
      <div className="checknote ok" role="status">
        <CheckCircle2 />
        试运行通过 · {new Date(note.at).toLocaleTimeString('zh-CN')}
        {note.input != null &&
          note.output != null &&
          ' · ' + (note.input + note.output).toLocaleString() + ' Token'}
      </div>
    )
  if (note?.issue || needsSeparateLogin(status))
    return (
      <div className="checknote problem" role="status">
        <ShieldAlert />
        <span>
          {note?.issue ||
            (p.separateLogin
              ? '请检查应用数据目录是否可写，或在编辑中切换登录方式。'
              : status === codexApi
                ? '独立登录可保留原有 API 配置。'
                : status === codexHomeInvalid
                  ? '请检查 CODEX_HOME，或使用独立登录。原来的目录和系统设置会保留。'
                  : '请先安装到默认的当前用户目录，再从桌面打开。仍受限时可独立登录。')}
        </span>
      </div>
    )
  return null
}
