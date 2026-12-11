import { describe, expect, it } from 'vitest'
import { previewAssessment } from '../domain/ratingAssessment'
import { createDemoRepository, DEMO_LINKED_PLAYER_ID, DEMO_ROSTER_ID, DEMO_USER_ID, upgradeLegacyDemoPlayers, type DemoStorage } from './demoRepository'

const memoryStorage = (): DemoStorage => {
  const values = new Map<string, string>()
  return { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => { values.set(key, value) } }
}

describe('demo repository', () => {
  it('opens the seeded demo roster as its owner without any account', async () => {
    const demo = createDemoRepository(memoryStorage())
    expect(await demo.findExistingRosterId(DEMO_USER_ID)).toBe(DEMO_ROSTER_ID)
    expect(await demo.getRosterRole(DEMO_ROSTER_ID)).toBe('owner')
    const players = await demo.loadPlayers(DEMO_ROSTER_ID)
    expect(players.length).toBeGreaterThanOrEqual(10)
    expect(players.some(({ secondaryPosition }) => secondaryPosition === 'PO')).toBe(true)
  })

  it('keeps player edits in the browser storage between sessions', async () => {
    const storage = memoryStorage()
    const demo = createDemoRepository(storage)
    const [first] = await demo.loadPlayers(DEMO_ROSTER_ID)
    await demo.updatePlayer(first.id, { name: 'Renombrado', baseRating: 4, preferredPosition: 'DC', secondaryPosition: 'PO', icon: first.icon, color: first.color })
    const created = await demo.createPlayer(DEMO_ROSTER_ID, { name: 'Nuevo', baseRating: 6, learnedRating: 6, eloSeed: 6, preferredPosition: 'MC', icon: '⚽', color: '#000000' })
    await demo.setArchived(created.id, true)

    const reloaded = await createDemoRepository(storage).loadPlayers(DEMO_ROSTER_ID)
    expect(reloaded.find(({ id }) => id === first.id)).toMatchObject({ name: 'Renombrado', baseRating: 4, preferredPosition: 'DC', secondaryPosition: 'PO' })
    expect(reloaded.find(({ id }) => id === created.id)).toMatchObject({ name: 'Nuevo', archived: true })
  })

  it('refuses to record results instead of pretending they were saved', async () => {
    const demo = createDemoRepository(memoryStorage())
    await expect(demo.recordMatch()).rejects.toThrow('modo demo')
    await expect(demo.recordGuestMatch()).rejects.toThrow('modo demo')
    expect(await demo.loadHistory(DEMO_ROSTER_ID)).toEqual({ entries: [], hasMore: false })
  })

  it('converts a demo roster saved on the legacy 10-point scale once', async () => {
    const storage = memoryStorage()
    storage.setItem('fulbo-parejo:demo-players', JSON.stringify([{ id: 'a', name: 'Old', baseRating: 7, learnedRating: 7.5, eloSeed: 7, priorSd: 1, ratingSd: 0.4, icon: '⚽', color: '#000' }]))
    const [player] = await createDemoRepository(storage).loadPlayers(DEMO_ROSTER_ID)
    expect(player).toMatchObject({ baseRating: 70, learnedRating: 75, eloSeed: 70, priorSd: 10, ratingSd: 4 })
    expect(upgradeLegacyDemoPlayers([player])).toEqual([player])
  })

  it('stores the prior uncertainty of a created player', async () => {
    const demo = createDemoRepository(memoryStorage())
    const created = await demo.createPlayer(DEMO_ROSTER_ID, { name: 'Prior', baseRating: 60, learnedRating: 60, eloSeed: 60, priorSd: 7.5, ratingSd: 7.5, icon: '⚽', color: '#000000' })
    expect((await demo.loadPlayers(DEMO_ROSTER_ID)).find(({ id }) => id === created.id)).toMatchObject({ priorSd: 7.5, ratingSd: 7.5 })
  })

  it('applies a rating assessment as a Bayesian observation and persists it', async () => {
    const storage = memoryStorage()
    const demo = createDemoRepository(storage)
    const players = await demo.loadPlayers(DEMO_ROSTER_ID)
    const target = players[0]
    const sd = target.ratingSd ?? target.priorSd ?? 10
    const expected = previewAssessment(target.learnedRating, sd, target.learnedRating + 10, 5)
    const updated = await demo.applyRatingAssessment(DEMO_ROSTER_ID, new Map([[target.id, target.learnedRating + 10]]))
    expect(updated.find(({ id }) => id === target.id)).toMatchObject({ learnedRating: expected.mean, ratingSd: expected.sd })
    expect(updated).toHaveLength(players.length)
    const reloaded = await createDemoRepository(storage).loadPlayers(DEMO_ROSTER_ID)
    expect(reloaded.find(({ id }) => id === target.id)?.learnedRating).toBe(expected.mean)
  })

  it('links the demo account to one player and serves only that card', async () => {
    const demo = createDemoRepository(memoryStorage())
    const [mine] = await demo.listMyPlayers()
    expect(mine).toMatchObject({ playerId: DEMO_LINKED_PLAYER_ID, rosterId: DEMO_ROSTER_ID })
    const card = await demo.loadMyPlayerCard(DEMO_LINKED_PLAYER_ID)
    expect(card.matches.length).toBeGreaterThan(3)
    expect(card.matches.every((match) => match.teammates.every((person) => !('learnedRating' in person)))).toBe(true)
    // Like the server: the band floor and a 0-100 evolution shape, never the rating.
    expect(card.player).not.toHaveProperty('learnedRating')
    expect([1, 40, 50, 60, 70, 80, 90]).toContain(card.player.levelBandFrom)
    expect(card.evolution).toHaveLength(card.matches.length)
    expect(Math.min(...card.evolution)).toBe(0)
    expect(Math.max(...card.evolution)).toBe(100)
    expect(card.matches.every((match) => !('ratingAfter' in match) && !('offset' in match))).toBe(true)
    await expect(demo.loadMyPlayerCard('1')).rejects.toThrow('No tenés acceso')
    await expect(demo.createPlayerLink('1')).rejects.toThrow('modo demo')
    expect(await demo.listPlayerAccounts(DEMO_ROSTER_ID)).toEqual([expect.objectContaining({ playerId: DEMO_LINKED_PLAYER_ID, status: 'linked' })])
  })
})
