import { decodePrivateProposal, type PrivateProposal } from '../domain/matchProposalContract'
import { supabase } from './supabase'

export async function requestPrivateProposal(rosterId: string, playerIds: readonly string[], signal?: AbortSignal): Promise<PrivateProposal> {
  if (!supabase) throw new Error('Falta configurar Supabase.')
  const { data, error } = await supabase.functions.invoke<unknown>('match-proposals', { body: { rosterId, playerIds }, signal })
  if (error) throw new Error('No se pudo armar el partido. Revisá la convocatoria o volvé a intentarlo.')
  return decodePrivateProposal(data, playerIds)
}
