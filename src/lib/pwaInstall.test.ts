import { afterEach, describe, expect, it, vi } from 'vitest'

afterEach(() => vi.unstubAllGlobals())

describe('Fulbo Parejo installation', () => {
  it('only offers an automatic reminder for the first explicitly saved roster', async () => {
    const { shouldRemindToInstall } = await import('./pwaInstall')
    const state = { authenticated: true, installed: false, deferred: false }
    const milestone = { kind: 'first-roster-saved' } as const
    expect(shouldRemindToInstall(null, state)).toBe(false)
    expect(shouldRemindToInstall(milestone, state)).toBe(true)
    expect(shouldRemindToInstall(milestone, { ...state, authenticated: false })).toBe(false)
    expect(shouldRemindToInstall(milestone, { ...state, installed: true })).toBe(false)
    expect(shouldRemindToInstall(milestone, { ...state, deferred: true })).toBe(false)
  })

  it('defers reminders for exactly 30 days without requiring browser storage', async () => {
    const { deferInstallPrompt, isInstallPromptDeferred, installPromptStorageKey } = await import('./pwaInstall')
    const storage = { getItem: vi.fn(), setItem: vi.fn() }
    const now = 1_800_000_000_000
    deferInstallPrompt(storage, now)
    expect(storage.setItem).toHaveBeenCalledWith(installPromptStorageKey, '1802592000000')
    storage.getItem.mockReturnValue('1802592000000')
    expect(isInstallPromptDeferred(storage, 1_802_591_999_999)).toBe(true)
    expect(isInstallPromptDeferred(storage, 1_802_592_000_000)).toBe(false)
    expect(isInstallPromptDeferred(null, now)).toBe(false)
    const blocked = () => { throw new Error('Storage blocked') }
    expect(() => deferInstallPrompt({ setItem: blocked }, now)).not.toThrow()
    expect(isInstallPromptDeferred({ getItem: blocked }, now)).toBe(false)
  })

  it('adapts manual guidance to iPadOS desktop identification, Android and desktop', async () => {
    const { installInstructions, isAppleMobile } = await import('./pwaInstall')
    expect(isAppleMobile('Macintosh', 5)).toBe(true)
    expect(installInstructions('Macintosh', 5)).toContain('Safari')
    expect(installInstructions('Android')).toContain('Agregar a pantalla principal')
    expect(installInstructions('Macintosh')).toContain('Instalar Fulbo Parejo')
  })

  it('only consumes the deferred native prompt on an explicit request and at most once', async () => {
    vi.resetModules()
    const browser = new EventTarget()
    vi.stubGlobal('window', browser)
    const { promptForInstall, subscribeToInstallAvailability } = await import('./pwaInstall')
    const states: boolean[] = []
    const unsubscribe = subscribeToInstallAvailability((available) => states.push(available))
    const prompt = vi.fn(async () => {})
    const event = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
      prompt,
      userChoice: Promise.resolve({ outcome: 'accepted' }),
    })
    browser.dispatchEvent(event)
    expect(event.defaultPrevented).toBe(true)
    expect(prompt).not.toHaveBeenCalled()
    expect(await promptForInstall()).toBe('accepted')
    expect(await promptForInstall()).toBe('unavailable')
    expect(states).toEqual([false, true, false])

    browser.dispatchEvent(event)
    browser.dispatchEvent(new Event('appinstalled'))
    expect(await promptForInstall()).toBe('unavailable')
    expect(prompt).toHaveBeenCalledTimes(1)
    unsubscribe()
  })
})
