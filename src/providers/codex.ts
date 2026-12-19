import { join, isAbsolute } from 'node:path'
import { lstatSync, mkdirSync, realpathSync } from 'node:fs'
import { ConnectionBlocked } from '../core/router'
import {
  codexApi,
  codexBlocked,
  codexHomeInvalid,
  codexReady,
  codexRestricted,
  codexSignIn,
  codexUnknown,
  type Profile,
} from '../shared'

// Only the official CLI ever opens its credentials. The UI can select a scope,
// never supply a directory or an arbitrary environment override.
export function codexEnvironment(
  p: Pick<Profile, 'provider' | 'separateLogin'>,
  env: NodeJS.ProcessEnv,
  dataRoot?: string,
): NodeJS.ProcessEnv {
  if (p.provider !== 'codex' || !p.separateLogin) return env
  if (!dataRoot || !isAbsolute(dataRoot)) throw Error('独立登录目录不可用')
  const root = realpathSync.native(dataRoot)
  const dir = join(root, '.codex-cli')
  const info = lstatSync(dir, { throwIfNoEntry: false })
  if (!info) mkdirSync(dir, { mode: 0o700, recursive: true })
  const current = lstatSync(dir)
  if (!current.isDirectory() || current.isSymbolicLink() || realpathSync.native(dir) !== dir)
    throw Error('独立登录目录必须是应用内的普通目录')
  return { ...env, CODEX_HOME: dir }
}

type CommandResult = { code: number | null; stdout: string; stderr: string }
const permission = /os error 5\b|access (?:is )?denied|permission denied|拒绝访问|权限不够|EACCES|EPERM/i
const startup =
  /could not create PATH aliases|failed to initialize (?:in-process app-server client|sqlite state runtime)|unable to create (?:the )?codex home/i

export function deniedAtStartup(stderr: string) {
  return stderr.split(/\r?\n/).some((line) => startup.test(line) && permission.test(line))
}

export function classifyCodexLogin({ code, stdout, stderr }: CommandResult) {
  const message = stdout + '\n' + stderr
  if (code === 0 && /(?:using|with)\s+(?:an? )?API\s*key/i.test(message)) return codexApi
  const signedIn = code === 0 && /^Logged in using ChatGPT\b/im.test(message)
  if (deniedAtStartup(message)) return signedIn ? codexRestricted : codexBlocked
  if (signedIn) return codexReady
  if (
    code !== 0 &&
    /CODEX_HOME points to [^\r\n]+, but that path (?:does not exist|is not a directory)/i.test(message)
  )
    return codexHomeInvalid
  if (/not logged in|not authenticated|please (?:run .*login|log in)/i.test(message)) return codexSignIn
  if (permission.test(message) && code !== 0) return codexBlocked
  return codexUnknown
}

// This failure applies to one connection. The router may still choose another
// authorized profile, but repeating immediately with the same identity cannot help.
export class CodexSetupError extends ConnectionBlocked {
  constructor(
    readonly status: string,
    separate = false,
  ) {
    super(
      status === codexHomeInvalid
        ? status + '。请检查系统中的 CODEX_HOME，或在模型连接中选择独立登录。'
        : status === codexRestricted || status === codexBlocked
          ? status +
            (separate
              ? '。请确认应用数据目录可写后重新检测。'
              : '。请用默认目录安装后重新打开，或在模型连接中选择独立登录。')
          : status,
    )
  }
}

export const codexTestPrompt =
  'This is an OmniTeam connection check. Do not use tools. Respond with only the plain text OMNITEAM_OK.'
