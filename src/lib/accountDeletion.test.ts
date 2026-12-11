import { describe, expect, it } from 'vitest'
import { ACCOUNT_DELETION_WORD, canConfirmAccountDeletion, describeDeletionOutcome, toAccountDeletionPreview } from './accountDeletion'

describe('account deletion preview', () => {
  it('maps the RPC rows and keeps rosters to delete first', () => {
    expect(toAccountDeletionPreview([
      { roster_id: 'a', roster_name: 'Shared', outcome: 'transfer', new_owner_name: 'Ana' },
      { roster_id: 'b', roster_name: 'Private', outcome: 'delete', new_owner_name: null },
      { roster_id: 'c', roster_name: 'Friends', outcome: 'leave', new_owner_name: null },
    ])).toEqual([
      { rosterId: 'b', rosterName: 'Private', outcome: 'delete', newOwnerName: null },
      { rosterId: 'a', rosterName: 'Shared', outcome: 'transfer', newOwnerName: 'Ana' },
      { rosterId: 'c', rosterName: 'Friends', outcome: 'leave', newOwnerName: null },
    ])
  })

  it('rejects an unknown outcome instead of hiding it', () => {
    expect(() => toAccountDeletionPreview([{ roster_id: 'a', roster_name: 'X', outcome: 'archive', new_owner_name: null }])).toThrow()
  })

  it('describes what happens to each roster', () => {
    expect(describeDeletionOutcome({ rosterId: 'b', rosterName: 'Private', outcome: 'delete', newOwnerName: null }))
      .toBe('Se borra con sus jugadores y partidos.')
    expect(describeDeletionOutcome({ rosterId: 'a', rosterName: 'Shared', outcome: 'transfer', newOwnerName: 'Ana' }))
      .toBe('Pasa a Ana, del cuerpo técnico, y se conserva.')
    expect(describeDeletionOutcome({ rosterId: 'c', rosterName: 'Friends', outcome: 'leave', newOwnerName: null }))
      .toBe('Perdés el acceso; el plantel sigue igual.')
  })

  it('only confirms with the exact word', () => {
    expect(ACCOUNT_DELETION_WORD).toBe('BORRAR')
    expect(canConfirmAccountDeletion('BORRAR')).toBe(true)
    expect(canConfirmAccountDeletion(' BORRAR ')).toBe(true)
    expect(canConfirmAccountDeletion('borrar')).toBe(false)
    expect(canConfirmAccountDeletion('')).toBe(false)
  })
})
