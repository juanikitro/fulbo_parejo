// What deleting the account does to each roster, as decided for the Play Store
// requirement: owned rosters pass to the oldest technical member or are deleted;
// access to rosters owned by others is removed.
export type AccountDeletionOutcome = 'delete' | 'transfer' | 'leave'

export type AccountDeletionPreviewEntry = {
  rosterId: string
  rosterName: string
  outcome: AccountDeletionOutcome
  newOwnerName: string | null
}

export type AccountDeletionPreviewRow = {
  roster_id: string
  roster_name: string
  outcome: string
  new_owner_name: string | null
}

export const ACCOUNT_DELETION_WORD = 'BORRAR'

const outcomeOrder: Record<AccountDeletionOutcome, number> = { delete: 0, transfer: 1, leave: 2 }

function isOutcome(value: string): value is AccountDeletionOutcome {
  return value in outcomeOrder
}

export function toAccountDeletionPreview(rows: AccountDeletionPreviewRow[]): AccountDeletionPreviewEntry[] {
  return rows.map((row) => {
    if (!isOutcome(row.outcome)) throw new Error(`Resultado de borrado desconocido: ${row.outcome}`)
    return { rosterId: row.roster_id, rosterName: row.roster_name, outcome: row.outcome, newOwnerName: row.new_owner_name }
  }).sort((a, b) => outcomeOrder[a.outcome] - outcomeOrder[b.outcome] || a.rosterName.localeCompare(b.rosterName, 'es'))
}

export function describeDeletionOutcome(entry: AccountDeletionPreviewEntry) {
  if (entry.outcome === 'delete') return 'Se borra con sus jugadores y partidos.'
  if (entry.outcome === 'transfer') return `Pasa a ${entry.newOwnerName ?? 'otra persona'}, del cuerpo técnico, y se conserva.`
  return 'Perdés el acceso; el plantel sigue igual.'
}

export function canConfirmAccountDeletion(value: string) {
  return value.trim() === ACCOUNT_DELETION_WORD
}
