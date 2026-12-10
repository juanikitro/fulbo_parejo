import { useRef } from 'react'
import type { DraftTeam, TeamAssignments } from '../domain/teamAssignments'
import type { Player } from '../domain/types'

interface TeamAssignmentControlsProps {
  players: Player[]
  proposal: Record<DraftTeam, { players: readonly Pick<Player, 'id'>[] }> | null
  assignments: TeamAssignments
  onAssignmentChange: (id: string, team: DraftTeam | undefined) => void
  onClear: () => void
}

export function TeamAssignmentControls({ players, proposal, assignments, onAssignmentChange, onClear }: TeamAssignmentControlsProps) {
  const summaryRef = useRef<HTMLElement>(null)
  const proposedTeams = new Map<string, string>()
  for (const player of proposal?.teamOne.players ?? []) proposedTeams.set(player.id, 'Actual: Claro')
  for (const player of proposal?.teamTwo.players ?? []) proposedTeams.set(player.id, 'Actual: Oscuro')

  return (
    <details className="team-assignments">
      <summary ref={summaryRef}>Fijar jugadores{assignments.size > 0 && ` · ${assignments.size}`}</summary>
      <p className="muted">Elegí el equipo de cada jugador que quieras fijar. El resto se equilibra al armar los equipos.</p>
      {proposal && <p className="muted">La propuesta actual solo cambia cuando volvés a armar los equipos.</p>}
      {assignments.size > 0 && <button type="button" onClick={() => {
        onClear()
        summaryRef.current?.focus({ preventScroll: true })
      }}>Quitar todas las asignaciones</button>}
      <div className="team-assignment-list">
        {players.map(({ id, name }) => (
          <label className="team-assignment-row" key={id}>
            <span><strong>{name}</strong>{proposedTeams.has(id) && <small>{proposedTeams.get(id)}</small>}</span>
            <select
              aria-label={`Equipo fijo de ${name}`}
              value={assignments.get(id) ?? ''}
              onChange={({ currentTarget }) => {
                const { value } = currentTarget
                onAssignmentChange(id, value === 'teamOne' || value === 'teamTwo' ? value : undefined)
              }}
            >
              <option value="">Sin fijar</option>
              <option value="teamOne">Claro</option>
              <option value="teamTwo">Oscuro</option>
            </select>
          </label>
        ))}
      </div>
    </details>
  )
}
