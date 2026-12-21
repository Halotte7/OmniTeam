import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react'
import { X } from 'lucide-react'

/** A non-modal editor in the workspace. Keep the task and its controls accessible. */
export function TaskPanel({
  name,
  close,
  children,
}: {
  name: string
  close: () => void
  children: ReactNode
}) {
  const ref = useRef<HTMLElement>(null)
  const onClose = useRef(close)
  onClose.current = close
  useLayoutEffect(() => {
    const node = ref.current!
    const invoker = document.activeElement
    const main = node.closest('main')
    const before = main?.scrollTop ?? 0
    const target = node.querySelector<HTMLElement>('[data-focus]') || node
    target.focus({ preventScroll: true })
    if (main) {
      const panel = node.getBoundingClientRect()
      const area = main.getBoundingClientRect()
      if (panel.bottom > area.bottom || panel.top < area.top)
        main.scrollTop += Math.min(panel.top - area.top - 12, panel.bottom - area.bottom + 16)
    }
    return () => {
      if (!main || !node.contains(document.activeElement)) return
      if (invoker instanceof HTMLElement && invoker.isConnected) invoker.focus({ preventScroll: true })
      main.scrollTop = before
    }
  }, [name])
  useEffect(() => {
    const escape = (e: KeyboardEvent) => {
      if (
        e.key !== 'Escape' ||
        e.defaultPrevented ||
        e.isComposing ||
        ref.current?.closest('[hidden]') ||
        document.querySelector('dialog[open]')
      )
        return
      e.preventDefault()
      onClose.current()
    }
    window.addEventListener('keydown', escape)
    return () => window.removeEventListener('keydown', escape)
  }, [])
  return (
    <section
      ref={ref}
      className="task-panel"
      role="dialog"
      aria-modal="false"
      aria-label={name}
      tabIndex={-1}
    >
      <div className="task-panel-title row">
        <h2 className="fill">{name}</h2>
        <button className="bare icon" aria-label="关闭" onClick={close} title="收起 · Esc">
          <X />
        </button>
      </div>
      <div className="modalbody">{children}</div>
    </section>
  )
}
