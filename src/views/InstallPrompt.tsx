import { useEffect, useRef, useState } from 'react'
import { useBackLayer } from '../lib/backStack'
import {
  deferInstallPrompt, installInstructions, isAppleMobile, isInstallPromptDeferred,
  isInstalledApp, promptForInstall, shouldRemindToInstall, standaloneDisplayMode,
  subscribeToInstallAvailability,
  type InstallReminderMilestone,
} from '../lib/pwaInstall'

function browserStorage() {
  try { return window.localStorage } catch { return null }
}

export function useInstallPrompt(accountId: string | null) {
  const [openForAccount, setOpenForAccount] = useState<string | null>(null)
  const [installed, setInstalled] = useState(isInstalledApp)
  const deferredHereUntil = useRef(0)

  useEffect(() => {
    const media = window.matchMedia(standaloneDisplayMode)
    const syncDisplay = () => setInstalled(isInstalledApp())
    const finishInstall = () => {
      setInstalled(true)
      setOpenForAccount(null)
    }
    media.addEventListener('change', syncDisplay)
    window.addEventListener('appinstalled', finishInstall)
    return () => {
      media.removeEventListener('change', syncDisplay)
      window.removeEventListener('appinstalled', finishInstall)
    }
  }, [])

  return {
    canOpen: accountId !== null && !installed,
    open: accountId !== null && openForAccount === accountId && !installed,
    openManually: () => { if (accountId && !installed) setOpenForAccount(accountId) },
    dismiss: () => {
      deferredHereUntil.current = deferInstallPrompt(browserStorage())
      setOpenForAccount(null)
    },
    // Called only after an explicit first roster save has succeeded, never at sign-in or auto-provision.
    remindAfterMilestone: (milestone: InstallReminderMilestone) => {
      if (accountId && shouldRemindToInstall(milestone, {
        authenticated: true,
        installed,
        deferred: Date.now() < deferredHereUntil.current || isInstallPromptDeferred(browserStorage()),
      })) setOpenForAccount(accountId)
    },
  }
}

export function InstallAppButton({ onOpen }: { onOpen: () => void }) {
  return <button type="button" className="system-help-button install-app-button" aria-label="Instalar Fulbo Parejo como app" title="Instalar app" onClick={onOpen}>
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v11m0 0 4-4m-4 4-4-4M5 15v4h14v-4" /></svg>
  </button>
}

export default function InstallPrompt({ onDismiss }: { onDismiss: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const opener = useRef<HTMLElement | null>(null)
  const [nativePromptAvailable, setNativePromptAvailable] = useState(false)

  useEffect(() => subscribeToInstallAvailability(setNativePromptAvailable), [])
  useEffect(() => {
    const element = dialog.current
    opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    element?.showModal()
    return () => { element?.close() }
  }, [])

  const { userAgent, maxTouchPoints } = window.navigator
  const appleMobile = isAppleMobile(userAgent, maxTouchPoints)
  const canPrompt = !appleMobile && nativePromptAvailable

  const dismiss = () => {
    // Close while still mounted so the browser can leave the modal top layer and restore focus.
    dialog.current?.close()
    opener.current?.focus()
    onDismiss()
  }

  useBackLayer(dismiss)

  const install = async () => {
    const outcome = await promptForInstall()
    if (outcome !== 'unavailable' && dialog.current?.open) dismiss()
  }

  return <dialog
    ref={dialog}
    className="result-modal install-prompt"
    aria-labelledby="install-prompt-title"
    aria-describedby="install-prompt-description"
    onCancel={(event) => { event.preventDefault(); dismiss() }}
    onClick={(event) => {
      if (event.target !== event.currentTarget) return
      const bounds = event.currentTarget.getBoundingClientRect()
      if (event.clientX < bounds.left || event.clientX > bounds.right ||
        event.clientY < bounds.top || event.clientY > bounds.bottom) dismiss()
    }}
  >
    <img className="install-prompt-icon" src="/fulbo-parejo-logo.png" alt="" width="56" height="56" />
    <p className="eyebrow">FULBO PAREJO</p>
    <h2 id="install-prompt-title">Llevalo a tu inicio</h2>
    <p id="install-prompt-description">Abrí Fulbo Parejo como una app, sin buscarlo cada vez en el navegador.</p>
    {appleMobile
      ? <ol className="install-prompt-steps"><li>En <strong>Safari</strong>, tocá <strong>Compartir</strong>.</li><li>Elegí <strong>Agregar a pantalla de inicio</strong> y confirmá.</li></ol>
      : <p className="install-prompt-hint">{canPrompt ? 'Te va a aparecer la confirmación del navegador.' : installInstructions(userAgent, maxTouchPoints)}</p>}
    <div className="install-prompt-actions">
      <button type="button" className="cancel-button" onClick={dismiss}>{canPrompt ? 'Ahora no' : 'Entendido'}</button>
      {canPrompt && <button type="button" className="save-player" onClick={() => void install()}>Instalar</button>}
    </div>
  </dialog>
}
