// Ollama /api/chat. Never surface an unvalidated fragment, server error body,
// tool request or thinking field. Only a byte count leaves this module early.
type LocalFrame = {
  done: boolean
  done_reason?: string
  error?: string
  message?: { content?: unknown }
  model?: string
  eval_count?: number
  prompt_eval_count?: number
}
const wireLimit = 2_000_000

// Check a bounded suffix for a short exact cycle. Do not reject a file
// proposal on that basis: a generated dataset may legitimately be repetitive.
function repeating(text: string) {
  if (text.length < 480) return false
  const tail = text.slice(-480)
  for (let period = 1; period <= 80; period++) {
    if (tail.startsWith(tail.slice(period))) return !text.includes('"content"')
  }
  return false
}

export async function readLocalStream(res: Response, report?: (bytes: number) => void) {
  const reader = res.body?.getReader()
  if (!reader) throw Error('本地模型响应为空')
  const decoder = new TextDecoder('utf-8', { fatal: true })
  let pending = ''
  let wire = 0
  let text = ''
  let bytes = 0
  let nextCheck = 480
  let last: LocalFrame | undefined
  const accept = (row: string) => {
    if (!row.trim()) return
    if (last) throw Error('本地模型重复结束响应')
    let frame: LocalFrame
    try {
      frame = JSON.parse(row)
    } catch {
      throw Error('本地模型流格式错误')
    }
    if (!frame || typeof frame !== 'object' || 'error' in frame) throw Error('本地模型推理中断')
    const part = frame.message?.content
    if (typeof frame.done !== 'boolean' || (part != null && typeof part !== 'string'))
      throw Error('本地模型流缺少必要字段')
    if (typeof part === 'string' && part) {
      text += part
      bytes += Buffer.byteLength(part)
      if (text.length >= nextCheck) {
        if (repeating(text)) throw Error('本地模型连续重复输出，已中止本次生成')
        nextCheck = text.length + 32
      }
      if (!frame.done) report?.(bytes)
    }
    if (frame.done) last = frame
  }
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      wire += value.length
      if (wire > wireLimit) throw Error('本地模型响应过大')
      pending += decoder.decode(value, { stream: true })
      let start = 0
      for (let end = pending.indexOf('\n'); end !== -1; end = pending.indexOf('\n', start)) {
        accept(pending.slice(start, end))
        start = end + 1
      }
      pending = pending.slice(start)
    }
    accept(pending + decoder.decode())
    const result: LocalFrame | undefined = last
    if (!result) throw Error('本地模型流提前结束，未收到完整回执')
    if (result.done_reason === 'length') throw Error('本地模型输出达到长度限制，请精简任务')
    return {
      model: result.model,
      message: { content: text },
      prompt_eval_count: result.prompt_eval_count,
      eval_count: result.eval_count,
    }
  } catch (err) {
    await reader.cancel().catch(() => {})
    throw err
  } finally {
    reader.releaseLock()
  }
}
