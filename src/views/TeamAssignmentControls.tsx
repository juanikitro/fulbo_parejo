import { useState } from 'react'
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
  const [assignmentMode, setAssignmentMode] = useState(false)
  const proposedTeams = new Map<string, string>()
  for (const player of proposal?.teamOne.players ?? []) proposedTeams.set(player.id, 'Actual: Claro')
  for (const player of proposal?.teamTwo.players ?? []) proposedTeams.set(player.id, 'Actual: Oscuro')

  return (
    <section className="team-assignments" aria-label="Fijar jugadores">
      <div className="team-assignment-heading"><div><strong>Fijar jugadores{assignments.size > 0 && ` · ${assignments.size}`}</strong><p className="muted">Elegí qué jugadores quedan en cada equipo antes de armar.</p></div>
        <button type="button" aria-pressed={assignmentMode} onClick={() => setAssignmentMode((value) => !value)}>{assignmentMode ? 'Cerrar asignación' : 'Asignar desde el plantel'}</button></div>
      {proposal && <p className="muted">La propuesta actual cambia al volver a armar los equipos.</p>}
      {assignments.size > 0 && <button type="button" onClick={() => {
        onClear()
      }}>Quitar todas las asignaciones</button>}
      {assignmentMode && <div className="team-assignment-list">
        {players.map(({ id, name }) => (
          <div className="team-assignment-row" key={id}>
            <span><strong>{name}</strong>{proposedTeams.has(id) && <small>{proposedTeams.get(id)}</small>}</span>
            <div role="group" aria-label={`Equipo fijo de ${name}`}>
              <button type="button" aria-pressed={assignments.get(id) === 'teamOne'} onClick={() => onAssignmentChange(id, assignments.get(id) === 'teamOne' ? undefined : 'teamOne')}>Claro</button>
              <button type="button" aria-pressed={assignments.get(id) === 'teamTwo'} onClick={() => onAssignmentChange(id, assignments.get(id) === 'teamTwo' ? undefined : 'teamTwo')}>Oscuro</button>
            </div>
          </div>
        ))}
      </div>}
    </section>
  )
}
