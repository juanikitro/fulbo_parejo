import { describe, expect, it } from 'vitest'
import { createListedPlayers, listedPlayerDraft } from './callupListCreate'
import { priorFromNumber } from '../domain/initialRating'
import type { Player } from '../domain/types'

const defaults = { rating: 50, confidence: 'low' as const, scale: 100, rosterSize: 2 }

describe('listedPlayerDraft', () => {
  it('starts a new player like the editor number mode does: learned = base = seed = prior mean', () => {
    const prior = priorFromNumber(50, 'low', 100)
    expect(listedPlayerDraft({ key: 'l1', name: 'Bartolomé', rating: '', position: '' }, 0, defaults)).toMatchObject({
      name: 'Bartolomé', baseRating: prior.mean, learnedRating: prior.mean, eloSeed: prior.mean, priorSd: prior.sd, ratingSd: prior.sd,
    })
  })

  it('uses the row override, keeps the position and varies icon and colour', () => {
    const first = listedPlayerDraft({ key: 'l1', name: 'Ana', rating: '72,5', position: 'PO' }, 0, defaults)
    const second = listedPlayerDraft({ key: 'l2', name: 'Bea', rating: '', position: '' }, 1, defaults)
    expect(first).toMatchObject({ baseRating: 72.5, preferredPosition: 'PO' })
    expect(second.preferredPosition).toBeUndefined()
    expect([first.icon, first.color]).not.toEqual([second.icon, second.color])
  })

  it('refuses an override outside the scale', () => {
    expect(() => listedPlayerDraft({ key: 'l1', name: 'Ana', rating: '11', position: '' }, 0, { ...defaults, scale: 10 })).toThrow('La media de Ana no es válida.')
  })
})

describe('createListedPlayers', () => {
  it('creates in list order and reports failures per row without stopping', async () => {
    const calls: string[] = []
    const outcome = await createListedPlayers([
      { key: 'l1', name: 'Ana', rating: '', position: '' },
      { key: 'l2', name: 'Bea', rating: '', position: '' },
      { key: 'l3', name: 'Caro', rating: '', position: '' },
    ], defaults, async (player) => {
      calls.push(player.name)
      if (player.name === 'Bea') throw new Error('Sin conexión')
      return { ...player, id: `id-${player.name}` } as Player
    })
    expect(calls).toEqual(['Ana', 'Bea', 'Caro'])
    expect([...outcome.created.keys()]).toEqual(['l1', 'l3'])
    expect(outcome.created.get('l3')!.id).toBe('id-Caro')
    expect([...outcome.failed]).toEqual([['l2', 'Sin conexión']])
  })
})
