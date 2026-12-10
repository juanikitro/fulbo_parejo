import { describe, expect, it, vi } from 'vitest'
import { clearPendingInvite, readInviteToken, rememberPendingInvite, resolveStartupRoster, loadRosterForRole, type StartupDeps } from './rosterStartup'

const own = { id: 'own', name: 'Mi plantel', ownerId: 'friend' }
const shared = { id: 'shared', name: 'Fútbol de los lunes', ownerId: 'owner' }

const deps = (overrides: Partial<StartupDeps> = {}): StartupDeps => ({
  acceptInvitation: vi.fn().mockResolvedValue('shared'),
  loadAccessibleRosters: vi.fn().mockResolvedValue([own, shared]),
  loadActiveRosterId: vi.fn().mockResolvedValue(null),
  saveActiveRosterId: vi.fn().mockResolvedValue(undefined),
  findExistingRosterId: vi.fn().mockResolvedValue('own'),
  ...overrides,
})

describe('resolveStartupRoster', () => {
  it('opens the invited roster and remembers it for the next visit', async () => {
    const d = deps()

    await expect(resolveStartupRoster('token', d)).resolves.toEqual({ rosterId: 'shared', rosters: [own, shared], joined: true })

    expect(d.saveActiveRosterId).toHaveBeenCalledWith('shared')
    expect(d.findExistingRosterId).not.toHaveBeenCalled()
  })

  it('reopens the remembered shared roster after a reload instead of the own roster', async () => {
    const d = deps({ loadActiveRosterId: vi.fn().mockResolvedValue('shared') })

    await expect(resolveStartupRoster(null, d)).resolves.toEqual({ rosterId: 'shared', rosters: [own, shared], joined: false })

    expect(d.findExistingRosterId).not.toHaveBeenCalled()
  })

  it('falls back to findExistingRosterId when the remembered roster is no longer accessible', async () => {
    const d = deps({ loadActiveRosterId: vi.fn().mockResolvedValue('revoked') })

    await expect(resolveStartupRoster(null, d)).resolves.toMatchObject({ rosterId: 'own' })

    expect(d.findExistingRosterId).toHaveBeenCalledOnce()
  })

  it('waits for an explicit first save when the account has no roster', async () => {
    const d = deps({ loadAccessibleRosters: vi.fn().mockResolvedValue([]), findExistingRosterId: vi.fn().mockResolvedValue(null) })
    await expect(resolveStartupRoster(null, d)).resolves.toEqual({ rosterId: null, rosters: [], joined: false })
    expect(d.loadAccessibleRosters).toHaveBeenCalledOnce()
    expect(d.saveActiveRosterId).not.toHaveBeenCalled()
  })

  it('opens a previously saved first roster without creating or renaming anything', async () => {
    const created = { id: 'created', name: 'Fútbol de los viernes', ownerId: 'new' }
    const d = deps({ loadAccessibleRosters: vi.fn().mockResolvedValue([created]), findExistingRosterId: vi.fn().mockResolvedValue('created') })
    await expect(resolveStartupRoster(null, d)).resolves.toEqual({ rosterId: 'created', rosters: [created], joined: false })
    expect(d.saveActiveRosterId).not.toHaveBeenCalled()
  })

  it('still opens the invited roster when remembering it fails', async () => {
    const d = deps({ saveActiveRosterId: vi.fn().mockRejectedValue(new Error('offline')) })

    await expect(resolveStartupRoster('token', d)).resolves.toMatchObject({ rosterId: 'shared', joined: true })
  })
})

describe('opening a roster by role', () => {
  const manager = vi.fn(() => Promise.resolve({ players: ['private'] }))
  const proposal = vi.fn(() => Promise.resolve([{ id: 'one', name: 'Ana' }]))

  it('fetches only the proposal catalog for a player account', async () => {
    await expect(loadRosterForRole(() => Promise.resolve('player'), manager, proposal))
      .resolves.toEqual({ role: 'player', catalog: [{ id: 'one', name: 'Ana' }] })
    expect(manager).not.toHaveBeenCalled()
  })

  it('retains manager data for the technical role', async () => {
    await expect(loadRosterForRole(() => Promise.resolve('technical'), manager, proposal))
      .resolves.toEqual({ role: 'technical', data: { players: ['private'] } })
  })

  it('does not commit manager data when the account loses privileges during loading', async () => {
    const role = vi.fn<() => Promise<'technical' | 'player'>>().mockResolvedValueOnce('technical').mockResolvedValue('player')
    await expect(loadRosterForRole(role, manager, proposal)).rejects.toThrow('El acceso al plantel cambió')
  })

  it('does not load roster data for an unrecognized account', async () => {
    const denyManager = vi.fn(async () => ({ players: [] }))
    const denyProposal = vi.fn(async () => [])
    await expect(loadRosterForRole(() => Promise.resolve(null), denyManager, denyProposal)).rejects.toThrow()
    expect(denyManager).not.toHaveBeenCalled()
    expect(denyProposal).not.toHaveBeenCalled()
  })
})

describe('pending invite', () => {
  const storage = () => {
    const values = new Map<string, string>()
    return { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => void values.set(key, value), removeItem: (key: string) => void values.delete(key) }
  }

  it('keeps the invite token across the Google login redirect', () => {
    const store = storage()
    rememberPendingInvite('?invite=abc', store)

    expect(readInviteToken('', store)).toBe('abc')

    clearPendingInvite(store)
    expect(readInviteToken('', store)).toBeNull()
  })

  it('prefers the token in the URL over a stored one', () => {
    const store = storage()
    rememberPendingInvite('?invite=old', store)

    expect(readInviteToken('?invite=new', store)).toBe('new')
  })

  it('does nothing when the URL has no invite', () => {
    const store = storage()
    rememberPendingInvite('', store)

    expect(readInviteToken('', store)).toBeNull()
  })
})
