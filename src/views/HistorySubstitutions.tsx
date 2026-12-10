import { useState } from 'react'
import { availableReplacementPlayers, type SubstitutionPlayer, type SubstitutionSlot } from '../domain/historySubstitutions'

type HistorySubstitutionsProps = {
  slots: SubstitutionSlot[]
  players: SubstitutionPlayer[]
  unassignedPlayerId: string | null
  drafts: ReadonlyMap<string, string>
  saving: boolean
  onChange: (outgoingPlayerId: string, incomingPlayerId: string) => void
}

export default function HistorySubstitutions({ slots, players, unassignedPlayerId, drafts, saving, onChange }: HistorySubstitutionsProps) {
  const [openPlayerId, setOpenPlayerId] = useState<string | null>(null)
  const playerNames = new Map(players.map(({ id, name }) => [id, name]))
  return <fieldset className="history-substitutions">
    <legend>Jugadores del partido</legend>
    <p className="muted">Los cambios conservan el equipo y actualizan las medias desde este partido.</p>
    {([1, 2] as const).map((team) => <section className="history-substitution-team" key={team} aria-label={team === 1 ? 'Equipo Claro' : 'Equipo Oscuro'}>
      <h3>{team === 1 ? 'Claro' : 'Oscuro'}</h3>
      {slots.filter((slot) => slot.team === team).map((slot) => {
        const options = availableReplacementPlayers(slots, players, unassignedPlayerId, drafts, slot.playerId)
        const selected = drafts.get(slot.playerId) ?? slot.playerId
        return <div className="history-substitution-player" key={slot.playerId}>
          <span>{playerNames.get(selected) ?? selected}</span>
          <button type="button" className="history-substitution-trigger" aria-label={`Cambiar jugador de ${playerNames.get(selected) ?? selected}`} aria-expanded={openPlayerId === slot.playerId} disabled={saving}
            onClick={() => setOpenPlayerId((current) => current === slot.playerId ? null : slot.playerId)}>Cambiar</button>
          {openPlayerId === slot.playerId && <label className="history-substitution-select-label">Elegir reemplazo
            <select autoFocus value={selected} disabled={saving} onChange={(event) => { onChange(slot.playerId, event.target.value); setOpenPlayerId(null) }}>
              <option value={slot.playerId}>{playerNames.get(slot.playerId) ?? slot.playerId} (actual)</option>
              {[...new Set(options.concat(selected !== slot.playerId ? [selected] : []))].map((id) => <option value={id} key={id}>{playerNames.get(id) ?? id}{id === slot.originalPlayerId && id !== slot.playerId ? ' (restaurar)' : ''}</option>)}
            </select>
          </label>}
        </div>
      })}
    </section>)}
  </fieldset>
}
