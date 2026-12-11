import { describe, expect, it } from 'vitest'
import { buildApplyPlan, buildReview, matchListName, nextCallupSelection, summarizeReview, type ReviewRow } from './callupListReview'
import { parseWhatsAppList } from './whatsappList'

const roster = [
  { id: 'juan', name: 'Juan' },
  { id: 'juani', name: 'Juani' },
  { id: 'nicolas', name: 'Nicolás' },
  { id: 'perez', name: 'Juan Pérez' },
  { id: 'nacho', name: 'Ignacio' },
  { id: 'fede', name: 'Fede' },
  { id: 'tomi', name: 'Tomi' },
  { id: 'lucas', name: 'Lucas' },
]
const ids = (name: string, players = roster) => {
  const match = matchListName(name, players)
  return match.kind === 'similar' ? match.candidates.map(({ playerId }) => playerId) : match
}

describe('matchListName', () => {
  it('matches exactly ignoring case, accents and spacing', () => {
    expect(matchListName('NICOLAS', roster)).toEqual({ kind: 'exact', playerId: 'nicolas' })
    expect(matchListName('juan  pérez', roster)).toEqual({ kind: 'exact', playerId: 'perez' })
    expect(matchListName('JuanPerez', roster)).toEqual({ kind: 'exact', playerId: 'perez' })
  })

  it('proposes Juan for Juani and Nicolás for Nico, never an exact match', () => {
    expect(ids('Juanchi', roster.filter(({ id }) => id !== 'juani'))).toEqual(['juan', 'perez'])
    expect(ids('Nico')).toEqual(['nicolas'])
    expect(ids('Federico')).toEqual(['fede'])
  })

  it('knows common nicknames that share no prefix', () => {
    expect(ids('Nacho')).toEqual(['nacho'])
    const match = matchListName('Nacho', roster)
    expect(match.kind === 'similar' && match.candidates[0]!.reason).toBe('nickname')
  })

  it('matches an initial against the surname', () => {
    const match = matchListName('Juan P.', roster)
    expect(match.kind === 'similar' && match.candidates[0]).toMatchObject({ playerId: 'perez', reason: 'initial' })
    expect(ids('Juan G.')).toEqual(['juan', 'juani'])
    const reversed = matchListName('J. Pérez', roster)
    expect(reversed.kind === 'similar' && reversed.candidates[0]).toMatchObject({ playerId: 'perez', reason: 'initial' })
  })

  it('catches small typos', () => {
    expect(ids('Lucsa')).toEqual(['lucas'])
    expect(ids('Tommi')).toEqual(['tomi'])
  })

  it('offers several candidates, best first, when the name is ambiguous', () => {
    expect(ids('Juancito')).toEqual(['juan', 'juani', 'perez'])
  })

  it('returns several exact homonyms as candidates instead of choosing one', () => {
    const twins = [{ id: 'a', name: 'Pedro' }, { id: 'b', name: 'pedro' }]
    expect(matchListName('Pedro', twins)).toMatchObject({ kind: 'similar', candidates: [{ playerId: 'a', reason: 'same-name' }, { playerId: 'b', reason: 'same-name' }] })
  })

  it('says unknown when nothing is close', () => {
    expect(matchListName('Bartolomé', roster)).toEqual({ kind: 'unknown' })
    expect(matchListName('Lu', roster)).toEqual({ kind: 'unknown' })
  })
})

const review = (text: string, players = roster) => buildReview(parseWhatsAppList(text), players)
const decisions = (rows: ReviewRow[]) => rows.map(({ entry, decision }) => [entry.name, decision.kind])

describe('buildReview defaults', () => {
  it('selects exact matches, asks about similar ones and proposes creating unknown ones', () => {
    expect(decisions(review('1. Juan\n2. Nico\n3. Bartolomé'))).toEqual([['Juan', 'player'], ['Nico', 'pending'], ['Bartolomé', 'create']])
  })

  it('suggests goalkeeper for a new player whose note says so', () => {
    const rows = review('1. Bartolomé (arquero)\n2. Ramiro - va al arco\n3. Ezequiel (llega tarde)')
    expect(rows.map(({ decision }) => decision.kind === 'create' && decision.position)).toEqual(['PO', 'PO', ''])
  })

  it('ignores reserves, dropped players and duplicates, and makes +1s guests', () => {
    expect(decisions(review('1. Juan +1\n2. Fede ❌\n3. juan\nSuplentes\n1. Tomi'))).toEqual([
      ['Juan', 'player'], ['Invitado de Juan', 'guest'], ['Fede', 'ignore'], ['Juan', 'ignore'], ['Tomi', 'ignore'],
    ])
  })
})

const setDecision = (rows: ReviewRow[], index: number, decision: ReviewRow['decision']) => rows.map((row, at) => at === index ? { ...row, decision } : row)

describe('summarizeReview', () => {
  it('counts each kind of decision and is ready only when nothing is pending', () => {
    const rows = review('1. Juan\n2. Nico\n3. Bartolomé\n4. Invitado +1\nSuplentes\n1. Tomi')
    expect(summarizeReview(rows, roster)).toMatchObject({ matched: 1, toConfirm: 1, create: 2, guests: 1, ignored: 1, ready: false })
    const confirmed = setDecision(rows, 1, { kind: 'player', playerId: 'nicolas' })
    expect(summarizeReview(confirmed, roster)).toMatchObject({ matched: 2, toConfirm: 0, ready: true, problems: [] })
  })

  it('blocks choosing the same player for two lines', () => {
    const rows = setDecision(review('1. Juan\n2. Juancito'), 1, { kind: 'player', playerId: 'juan' })
    expect(summarizeReview(rows, roster).problems).toEqual([{ key: 'l2', kind: 'player-twice' }])
  })

  it('blocks creating a player whose name already exists or is repeated or empty', () => {
    let rows = review('1. Bartolomé\n2. Ramiro\n3. Ezequiel')
    rows = setDecision(rows, 0, { kind: 'create', name: 'juan', rating: '', position: '' })
    rows = setDecision(rows, 1, { kind: 'create', name: 'Ezequiel', rating: '', position: '' })
    rows = [...rows, { ...rows[0]!, entry: { ...rows[0]!.entry, key: 'l9' }, decision: { kind: 'create', name: '  ', rating: '', position: '' } }]
    expect(summarizeReview(rows, roster).problems).toEqual([
      { key: 'l1', kind: 'name-exists' }, { key: 'l2', kind: 'name-repeated' }, { key: 'l3', kind: 'name-repeated' }, { key: 'l9', kind: 'name-empty' },
    ])
  })

  it('rejects a rating override outside the roster scale', () => {
    const rows = setDecision(review('1. Bartolomé'), 0, { kind: 'create', name: 'Bartolomé', rating: '140', position: '' })
    expect(summarizeReview(rows, roster, 100).problems).toEqual([{ key: 'l1', kind: 'rating-invalid' }])
    const tenScale = setDecision(rows, 0, { kind: 'create', name: 'Bartolomé', rating: '11', position: '' })
    expect(summarizeReview(tenScale, roster, 10).problems).toEqual([{ key: 'l1', kind: 'rating-invalid' }])
  })
})

describe('buildApplyPlan', () => {
  it('lists the players to select, the players to create and the guests to add', () => {
    let rows = review('1. Juan\n2. Nico\n3. bartolomé\n4. Fede +1\nSuplentes\n1. Tomi')
    rows = setDecision(rows, 1, { kind: 'player', playerId: 'nicolas' })
    rows = setDecision(rows, 2, { kind: 'create', name: ' Bartolomé ', rating: '60', position: 'PO' })
    expect(buildApplyPlan(rows)).toEqual({
      playerIds: ['juan', 'nicolas', 'fede'],
      creates: [{ key: 'l3', name: 'Bartolomé', rating: '60', position: 'PO' }],
      guests: [{ key: 'l4+1', name: 'Invitado de Fede' }],
    })
  })
})

describe('nextCallupSelection', () => {
  it('replaces the call-up with the list but keeps players with a fixed team', () => {
    const next = nextCallupSelection({ current: new Set(['juan', 'tomi', 'lucas', 'guest:old']), keep: new Set(['lucas']), listed: ['juan', 'fede', 'guest:new'], replace: true })
    expect([...next].sort()).toEqual(['fede', 'guest:new', 'juan', 'lucas'])
  })

  it('adds to the current call-up when not replacing', () => {
    const next = nextCallupSelection({ current: new Set(['tomi']), keep: new Set(), listed: ['juan'], replace: false })
    expect([...next].sort()).toEqual(['juan', 'tomi'])
  })
})
