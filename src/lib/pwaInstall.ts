type InstallPromptOutcome = 'accepted' | 'dismissed' | 'unavailable'
type InstallAvailabilityListener = (available: boolean) => void
export type InstallReminderMilestone = Readonly<{ kind: 'first-roster-saved' }>

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<unknown>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

export const installPromptStorageKey = 'fulbo-parejo-install-prompt-deferred-until-v2'
const installPromptDeferralMs = 30 * 24 * 60 * 60 * 1000
export const standaloneDisplayMode = '(display-mode: standalone)'

let deferredPrompt: BeforeInstallPromptEvent | null = null
const availabilityListeners = new Set<InstallAvailabilityListener>()

function setDeferredPrompt(prompt: BeforeInstallPromptEvent | null) {
  deferredPrompt = prompt
  availabilityListeners.forEach((listener) => listener(prompt !== null))
}

// Capture early, but only invoke the platform prompt from an explicit button click.
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (event) => {
    const prompt = event as BeforeInstallPromptEvent
    if (typeof prompt.prompt !== 'function' || !prompt.userChoice) return
    event.preventDefault()
    setDeferredPrompt(prompt)
  })
  window.addEventListener('appinstalled', () => setDeferredPrompt(null))
}

export function subscribeToInstallAvailability(listener: InstallAvailabilityListener) {
  availabilityListeners.add(listener)
  listener(deferredPrompt !== null)
  return () => { availabilityListeners.delete(listener) }
}

export function isInstalledApp() {
  if (typeof window === 'undefined') return false
  const appleNavigator = window.navigator as Navigator & { standalone?: boolean }
  return window.matchMedia(standaloneDisplayMode).matches || appleNavigator.standalone === true
}

export function isInstallPromptDeferred(storage: Pick<Storage, 'getItem'> | null, now = Date.now()) {
  try {
    const deferredUntil = Number(storage?.getItem(installPromptStorageKey))
    return Number.isFinite(deferredUntil) && deferredUntil > now
  } catch {
    return false
  }
}

export function deferInstallPrompt(storage: Pick<Storage, 'setItem'> | null, now = Date.now()) {
  const deferredUntil = now + installPromptDeferralMs
  try {
    storage?.setItem(installPromptStorageKey, String(deferredUntil))
  } catch {
    // Browser storage can be disabled; the current dialog still closes.
  }
  return deferredUntil
}

export function shouldRemindToInstall(
  milestone: InstallReminderMilestone | null,
  { authenticated, installed, deferred }: { authenticated: boolean; installed: boolean; deferred: boolean },
) {
  return milestone?.kind === 'first-roster-saved' && authenticated && !installed && !deferred
}

export function isAppleMobile(userAgent: string, maxTouchPoints = 0) {
  return /iPad|iPhone|iPod/i.test(userAgent) || (/Macintosh/i.test(userAgent) && maxTouchPoints > 1)
}

export function installInstructions(userAgent: string, maxTouchPoints = 0) {
  if (isAppleMobile(userAgent, maxTouchPoints)) return 'Abrí Fulbo Parejo en Safari, tocá Compartir y elegí “Agregar a pantalla de inicio”.'
  if (/Android/i.test(userAgent)) return 'Abrí el menú ⋮ del navegador y elegí “Instalar app” o “Agregar a pantalla principal”.'
  return 'Abrí el menú del navegador y elegí “Instalar Fulbo Parejo” o “Instalar esta aplicación”.'
}

export async function promptForInstall(): Promise<InstallPromptOutcome> {
  const prompt = deferredPrompt
  if (!prompt) return 'unavailable'
  setDeferredPrompt(null)
  try {
    await prompt.prompt()
    return (await prompt.userChoice).outcome
  } catch {
    return 'unavailable'
  }
}
