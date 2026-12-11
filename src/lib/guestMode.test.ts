import { describe, expect, it } from 'vitest'
import { createDemoRepository, DEMO_ROSTER_ID, type DemoStorage } from './demoRepository'
import { createGuestRepository, GUEST_ROSTER_ID, guestPlayersFromNames, parsePlayerNames, readGuestMode, sampleGuestPlayers, writeGuestMode } from './guestMode'

const memoryStorage = (): DemoStorage & { values: Map<string, string> } => {
  const values = new Map<string, string>()
  return { values, getItem: (key) => values.get(key) ?? null, setItem: (key, value) => { values.set(key, value) }, removeItem: (key) => { values.delete(key) } }
}

describe('guest repository', () => {
  it('starts empty, under its own roster name, and never touches the dev demo roster', async () => {
    const storage = memoryStorage()
    const guest = createGuestRepository(storage)
    expect(await guest.loadPlayers(GUEST_ROSTER_ID)).toEqual([])
    expect(await guest.loadAccessibleRosters()).toEqual([expect.objectContaining({ id: GUEST_ROSTER_ID, name: 'Plantel de prueba' })])
    await guest.createPlayer(GUEST_ROSTER_ID, { name: 'Ana', baseRating: 50, learnedRating: 50, eloSeed: 50, icon: '⚽', color: '#000000' })

    const demo = await createDemoRepository(storage).loadPlayers(DEMO_ROSTER_ID)
    expect(demo.some(({ name }) => name === 'Ana')).toBe(false)
    expect(demo.length).toBeGreaterThanOrEqual(10)
    expect(await createGuestRepository(storage).loadPlayers(GUEST_ROSTER_ID)).toEqual([expect.objectContaining({ name: 'Ana' })])
  })

  it('loads the sample roster on the 0-100 scale and clears everything', async () => {
    const storage = memoryStorage()
    const guest = createGuestRepository(storage)
    await guest.replacePlayers(sampleGuestPlayers())
    const players = await guest.loadPlayers(GUEST_ROSTER_ID)
    expect(players.length).toBe(12)
    expect(players.every(({ baseRating }) => baseRating >= 40 && baseRating <= 100)).toBe(true)
    expect(guest.countPlayers()).toBe(12)

    guest.clear()
    expect(guest.countPlayers()).toBe(0)
    expect(await createGuestRepository(storage).loadPlayers(GUEST_ROSTER_ID)).toEqual([])
  })

  it('refuses server-only actions with a login hint instead of pretending', async () => {
    const guest = createGuestRepository(memoryStorage())
    await expect(guest.recordMatch()).rejects.toThrow('Entrá con Google')
    await expect(guest.createRosterInvitation()).rejects.toThrow('Entrá con Google')
  })
})

describe('guest mode flag', () => {
  it('remembers guest mode across reloads and forgets it on exit', () => {
    const storage = memoryStorage()
    expect(readGuestMode(storage)).toBe(false)
    writeGuestMode(storage, true)
    expect(readGuestMode(storage)).toBe(true)
    writeGuestMode(storage, false)
    expect(readGuestMode(storage)).toBe(false)
  })
})

describe('quick add', () => {
  it('splits names by line or comma, trims, drops blanks, bullets and duplicates (also against the roster)', () => {
    expect(parsePlayerNames(' Ana\n- Beto, Caro\n\n1. Dani\nana\nEze ', ['Eze'])).toEqual(['Ana', 'Beto', 'Caro', 'Dani'])
  })

  it('creates players at the roster mean with a default prior and varied identity', () => {
    const players = guestPlayersFromNames(['Ana', 'Beto'], [])
    expect(players).toEqual([
      expect.objectContaining({ name: 'Ana', baseRating: 50, learnedRating: 50, eloSeed: 50, priorSd: 10, ratingSd: 10 }),
      expect.objectContaining({ name: 'Beto', baseRating: 50 }),
    ])
    expect(players[0].icon).not.toBe(players[1].icon)
    const atRosterMean = guestPlayersFromNames(['Caro'], [{ id: 'x', name: 'X', baseRating: 60, learnedRating: 80, eloSeed: 60, icon: '⚽', color: '#000000' }])
    expect(atRosterMean[0]).toMatchObject({ baseRating: 80, priorSd: 10 })
  })
})
