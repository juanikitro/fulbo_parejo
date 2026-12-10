import type { RosterSummary } from './repository'
import type { RosterRole } from './rosterAccess'

export async function loadRosterForRole<Manager, Catalog>(
  loadRole: () => Promise<RosterRole | null>,
  loadManager: () => Promise<Manager>,
  loadCatalog: () => Promise<Catalog>,
) {
  const role = await loadRole()
  const confirmRole = async () => {
    if (await loadRole() !== role) throw new Error('El acceso al plantel cambió. Volvé a abrirlo.')
  }
  if (role === 'player') {
    const catalog = await loadCatalog()
    await confirmRole()
    return { role, catalog }
  }
  if (role === 'owner' || role === 'technical') {
    const data = await loadManager()
    await confirmRole()
    return { role, data }
  }
  throw new Error('Ya no tenés acceso a este plantel.')
}

export type StartupDeps = {
  acceptInvitation: (token: string) => Promise<string>
  loadAccessibleRosters: () => Promise<RosterSummary[]>
  loadActiveRosterId: () => Promise<string | null | undefined>
  saveActiveRosterId: (rosterId: string) => Promise<void>
  findExistingRosterId: () => Promise<string | null>
}

export type StartupRoster = { rosterId: string | null; rosters: RosterSummary[]; joined: boolean }

/**
 * Picks the roster to open on startup: the invited one, else the one the account last opened
 * (stored in roster_preferences), else the account's own or first shared roster.
 * A successful empty lookup requests onboarding without provisioning a roster.
 */
export async function resolveStartupRoster(token: string | null, deps: StartupDeps): Promise<StartupRoster> {
  if (token) {
    const rosterId = await deps.acceptInvitation(token)
    const [rosters] = await Promise.all([
      deps.loadAccessibleRosters(),
      // Remembering is best effort; acceptance itself already succeeded.
      deps.saveActiveRosterId(rosterId).catch(() => undefined),
    ])
    return { rosterId, rosters, joined: true }
  }
  const [rosters, activeId] = await Promise.all([deps.loadAccessibleRosters(), deps.loadActiveRosterId()])
  if (activeId && rosters.some((roster) => roster.id === activeId)) return { rosterId: activeId, rosters, joined: false }
  const rosterId = await deps.findExistingRosterId()
  if (!rosterId) {
    // A roster can disappear between reads; never turn a conflicting snapshot into onboarding.
    if (rosters.length) throw new Error('No se pudo confirmar el plantel disponible.')
    return { rosterId: null, rosters, joined: false }
  }
  const knownRosters = rosters.some((roster) => roster.id === rosterId) ? rosters : await deps.loadAccessibleRosters()
  if (!knownRosters.some((roster) => roster.id === rosterId)) throw new Error('No se pudo confirmar el plantel disponible.')
  return { rosterId, rosters: knownRosters, joined: false }
}

type InviteStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

const pendingInviteKey = 'fulbo-parejo-pending-invite'
const inviteFrom = (search: string) => new URLSearchParams(search).get('invite')

// The Google login redirect drops the ?invite= query, so the token is kept until the account accepts it.
export function rememberPendingInvite(search: string, storage: InviteStorage | null) {
  const token = inviteFrom(search)
  if (!token) return
  try { storage?.setItem(pendingInviteKey, token) } catch { /* Without storage the guest opens the link again after login. */ }
}

export function readInviteToken(search: string, storage: InviteStorage | null) {
  const token = inviteFrom(search)
  if (token) return token
  try { return storage?.getItem(pendingInviteKey) ?? null } catch { return null }
}

export function clearPendingInvite(storage: InviteStorage | null) {
  try { storage?.removeItem(pendingInviteKey) } catch { /* Nothing stored. */ }
}

export function browserStorage(): InviteStorage | null {
  try { return window.localStorage } catch { return null }
}
