import { describe, expect, it } from 'vitest'
import { buildPlayerLinkUrl, buildWhatsAppPlayerLinkUrl, cardChemistryMatches, cardHistory, clearPendingPlayerLink, myPlayerCardModel, parseMyPlayerCard, readPlayerLinkToken, rememberPendingPlayerLink, withoutPlayerLink } from './playerLink'

const memory = () => {
  const values = new Map<string, string>()
  return { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value) }, removeItem: (key: string) => { values.delete(key) } }
}

const rpcCard = {
  player: { id: 'me', name: 'Ana', icon: 'A', color: '#f00', preferredPosition: 'MC', secondaryPosition: null, learnedRating: '63.12345678', ratingSd: '7.1', archived: false },
  rosterName: 'Los del jueves',
  matches: [
    { id: 'm1', createdAt: '2026-12-01T20:00:00Z', result: 'win', goalDifference: 2, goals: 1, ratingAfter: '62.5', ratingSdAfter: '8', offset: '1.5',
      teammates: [{ id: 'b', name: 'Beto', icon: 'B', color: '#0f0' }], opponents: [{ id: 'c', name: 'Caro', icon: 'C', color: '#00f' }, { id: 'd', name: 'Dani', icon: 'D', color: '#000' }] },
    { id: 'm2', createdAt: '2026-12-05T20:00:00Z', result: 'draw', goalDifference: null, goals: null, ratingAfter: '63.1', ratingSdAfter: '7.5', offset: '0.6',
      teammates: [{ name: 'Primo', guest: true }], opponents: [{ id: 'b', name: 'Beto', icon: 'B', color: '#0f0' }, { name: 'Vecino', guest: true }] },
  ],
}

describe('player link', () => {
  it('builds a ?ficha= link and a WhatsApp message with it', () => {
    const url = buildPlayerLinkUrl('https://fulbo.app', '/', 'abc')
    expect(url).toBe('https://fulbo.app/?ficha=abc')
    const text = new URL(buildWhatsAppPlayerLinkUrl(url, 'Ana')).searchParams.get('text')!
    expect(text).toContain('Ana')
    expect(text).toContain(url)
  })

  it('keeps the token across the Google redirect and clears it', () => {
    const storage = memory()
    rememberPendingPlayerLink('?ficha=tok', storage)
    expect(readPlayerLinkToken('', storage)).toBe('tok')
    expect(readPlayerLinkToken('?ficha=fresh', storage)).toBe('fresh')
    clearPendingPlayerLink(storage)
    expect(readPlayerLinkToken('', storage)).toBeNull()
    expect(withoutPlayerLink('https://fulbo.app/?ficha=tok&x=1#/mi-ficha')).toBe('/?x=1#/mi-ficha')
  })

  it('parses the RPC card, turning numeric strings into numbers', () => {
    const card = parseMyPlayerCard(rpcCard)
    expect(card.player).toMatchObject({ name: 'Ana', learnedRating: 63.12345678, ratingSd: 7.1, preferredPosition: 'MC', secondaryPosition: undefined })
    expect(card.matches[0]).toMatchObject({ result: 'win', ratingAfter: 62.5, offset: 1.5, goals: 1 })
    expect(card.matches[1].teammates).toEqual([{ name: 'Primo', guest: true }])
  })

  it('maps the card to player history and to chemistry input without guests', () => {
    const card = parseMyPlayerCard(rpcCard)
    expect(cardHistory(card).map(({ result, ratingAfter }) => [result, ratingAfter])).toEqual([['win', 62.5], ['draw', 63.1]])
    expect(cardChemistryMatches(card)).toEqual([
      { outcome: 'team_one', teams: [['me', 'b'], ['c', 'd']] },
      { outcome: 'draw', teams: [['me'], ['b']] },
    ])
  })

  it('builds my figurita from my own card: band, streak and evolution, no partner under two shared matches', () => {
    expect(myPlayerCardModel(parseMyPlayerCard(rpcCard))).toMatchObject({
      name: 'Ana', band: { label: 'Figura', range: '60–69' }, record: { win: 1, draw: 1, loss: 0 },
      streak: { result: 'draw', count: 1 }, partner: null, evolution: [62.5, 63.1],
    })
  })
})
