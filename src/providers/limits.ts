import { version } from '../../package.json'
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { z } from 'zod'
import { codexReady, validLimits, type CodexLimits, type CodexWindow } from '../shared'
import { codexStatus, stopChild } from './cli'
import { CodexSetupError } from './codex'

const windowSchema = z.object({
  usedPercent: z.number().min(0).max(100),
  windowDurationMins: z.number().int().positive().max(5256000).nullish(),
  resetsAt: z.number().int().positive().max(253402300799).nullish(),
})
const unavailable = '官方未返回可用的 Codex 额度，请检查网络、账号或 CLI 版本'

// Retain only the Codex bucket and an allowlist of numeric fields.
// Credits, plan, account, request IDs and the full protocol response stay out of snapshots.
export function parseLimits(result: unknown, at = Date.now()): CodexLimits | undefined {
  const packet = z
    .object({ rateLimitsByLimitId: z.object({ codex: z.unknown() }).nullish(), rateLimits: z.unknown() })
    .safeParse(result)
  if (!packet.success) return
  const bucket = z
    .object({ limitId: z.literal('codex').nullish(), primary: z.unknown(), secondary: z.unknown() })
    .safeParse(packet.data.rateLimitsByLimitId?.codex ?? packet.data.rateLimits)
  if (!bucket.success) return
  const windows: CodexWindow[] = []
  for (const raw of [bucket.data.primary, bucket.data.secondary]) {
    const parsed = windowSchema.safeParse(raw)
    if (!parsed.success) continue
    const { usedPercent, windowDurationMins, resetsAt } = parsed.data
    windows.push({
      usedPercent,
      windowDurationMins: windowDurationMins ?? undefined,
      resetsAt: resetsAt ?? undefined,
    })
  }
  return validLimits({ at, windows }, at)
}

export async function readCodexLimits(exe: string, env: NodeJS.ProcessEnv, cancel: AbortSignal) {
  const signal = AbortSignal.any([cancel, AbortSignal.timeout(40000)])
  const status = await codexStatus(exe, AbortSignal.any([signal, AbortSignal.timeout(12000)]), env)
  if (status !== codexReady) throw new CodexSetupError(status)
  const dir = mkdtempSync(join(tmpdir(), 'omniteam-limits-'))
  try {
    signal.throwIfAborted()
    return await new Promise<CodexLimits>((resolve, reject) => {
      // stdio only. No sockets, threads, tool requests or rate-limit reset operations.
      const child = spawn(
        exe,
        [
          'app-server',
          '--listen',
          'stdio://',
          '--disable',
          'plugins',
          '--disable',
          'hooks',
          '--disable',
          'shell_tool',
          '--disable',
          'unified_exec',
          '--disable',
          'multi_agent',
          '-c',
          'mcp_servers={}',
          '-c',
          'analytics.enabled=false',
        ],
        {
          cwd: dir,
          env,
          windowsHide: true,
          shell: false,
          detached: process.platform !== 'win32',
          stdio: ['pipe', 'pipe', 'ignore'],
        },
      )
      const kill = stopChild(child)
      const send = (message: object) => child.stdin.write(JSON.stringify(message) + '\n')
      let pending = '',
        size = 0,
        step = 1
      let value: CodexLimits | undefined, grace: NodeJS.Timeout | undefined
      signal.addEventListener('abort', kill, { once: true })
      child.stdin.on('error', kill)
      child.on('error', () => reject(Error(unavailable)))
      child.on('close', () => {
        clearTimeout(grace)
        signal.removeEventListener('abort', kill)
        if (signal.aborted) reject(signal.reason)
        else if (value) resolve(value)
        else reject(Error(unavailable))
      })
      child.stdout.setEncoding('utf8')
      child.stdout.on('data', (part: string) => {
        if (step === 3) return
        size += Buffer.byteLength(part)
        if (size > 1048576) {
          kill()
          return
        }
        const lines = (pending + part).split('\n')
        pending = lines.pop()!
        for (const line of lines) {
          if (!line.trim()) continue
          try {
            const m = JSON.parse(line)
            if (m.method || m.id !== step) continue
            if (m.error || !m.result) {
              kill()
              return
            }
            if (step === 1) {
              step = 2
              send({ method: 'initialized', params: {} })
              send({ method: 'account/rateLimits/read', id: 2 })
            } else {
              step = 3
              value = parseLimits(m.result)
              child.stdin.end()
              grace = setTimeout(kill, 2000)
              return
            }
          } catch {
            kill()
            return
          }
        }
      })
      send({
        method: 'initialize',
        id: 1,
        params: {
          clientInfo: { name: 'omniteam', title: 'OmniTeam', version },
          capabilities: { experimentalApi: false },
        },
      })
    })
  } finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 3 })
  }
}
