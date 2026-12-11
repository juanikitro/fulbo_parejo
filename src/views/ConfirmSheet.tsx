import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { useSheet } from '../lib/sheetGestures'

export type ConfirmOptions = {
  title: string
  description?: string
  confirmLabel: string
  cancelLabel?: string
  /** Styles the confirm button as danger. Irreversible actions should set it. */
  destructive?: boolean
}

/** Promise-based request queue behind the sheet: at most one confirmation is pending at a time. */
export function createConfirmController(onChange: (request: ConfirmOptions | null) => void) {
  let pending: ((accepted: boolean) => void) | null = null
  return {
    confirm(options: ConfirmOptions): Promise<boolean> {
      pending?.(false)
      return new Promise<boolean>((resolve) => { pending = resolve; onChange(options) })
    },
    settle(accepted: boolean) {
      const resolve = pending
      pending = null
      onChange(null)
      resolve?.(accepted)
    },
  }
}

export function ConfirmSheet({ title, description, confirmLabel, cancelLabel = 'Cancelar', destructive = false, onResolve }: ConfirmOptions & { onResolve: (accepted: boolean) => void }) {
  const titleId = useId()
  const descriptionId = useId()
  const cancelRef = useRef<HTMLButtonElement>(null)
  const sheet = useSheet<HTMLElement>(() => onResolve(false), undefined, { detent: 'half' })

  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    cancelRef.current?.focus()
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.preventDefault(); onResolve(false) } }
    window.addEventListener('keydown', onKeyDown)
    return () => { window.removeEventListener('keydown', onKeyDown); if (opener?.isConnected) opener.focus() }
  }, [onResolve])

  return <div className="modal-backdrop confirm-backdrop" onMouseDown={() => onResolve(false)}>
    <section ref={sheet} className="result-modal confirm-sheet" role="alertdialog" aria-modal="true" aria-labelledby={titleId} aria-describedby={description ? descriptionId : undefined} onMouseDown={(event) => event.stopPropagation()}>
      <div className="sheet-grab" aria-hidden="true" />
      <div className="form-heading"><h2 id={titleId}>{title}</h2></div>
      {description && <p id={descriptionId} className="confirm-description">{description}</p>}
      <div className="modal-actions">
        <button type="button" className="cancel-button" autoFocus ref={cancelRef} onClick={() => onResolve(false)}>{cancelLabel}</button>
        <button type="button" className={destructive ? 'save-player danger-button' : 'save-player'} onClick={() => onResolve(true)}>{confirmLabel}</button>
      </div>
    </section>
  </div>
}

/** `const { confirm, confirmSheet } = useConfirm()`: render `confirmSheet` once and `await confirm({...})` anywhere. */
export function useConfirm(): { confirm: (options: ConfirmOptions) => Promise<boolean>; confirmSheet: ReactNode } {
  const [request, setRequest] = useState<ConfirmOptions | null>(null)
  const controller = useMemo(() => createConfirmController(setRequest), [])
  useEffect(() => () => controller.settle(false), [controller])
  return { confirm: controller.confirm, confirmSheet: request ? <ConfirmSheet {...request} onResolve={controller.settle} /> : null }
}
