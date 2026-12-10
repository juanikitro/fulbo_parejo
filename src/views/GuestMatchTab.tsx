import { useEffect, useRef, useState } from 'react'
import { positionLabel } from '../data/catalog'
import type { PrivateProposal, ProposalPlayer } from '../domain/matchProposalContract'
import { requestPrivateProposal } from '../lib/matchProposalClient'

export default function GuestMatchTab({ rosterId, catalog }: { rosterId: string; catalog: ProposalPlayer[] }) {
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [proposal, setProposal] = useState<PrivateProposal | null>(null)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const request = useRef<AbortController | null>(null)

  useEffect(() => () => request.current?.abort(), [])

  const select = (id: string) => {
    setSelected((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else if (next.size < 32) next.add(id)
      return next
    })
    setProposal(null)
    setError(null)
  }

  const makeTeams = async () => {
    if (request.current || selected.size < 2) return
    const controller = new AbortController()
    request.current = controller
    setPending(true)
    setError(null)
    try {
      const result = await requestPrivateProposal(rosterId, [...selected], controller.signal)
      if (!controller.signal.aborted) setProposal(result)
    } catch (error) {
      if (!controller.signal.aborted) setError(error instanceof Error ? error.message : 'No se pudo armar el partido.')
    } finally {
      request.current = null
      if (!controller.signal.aborted) setPending(false)
    }
  }

  const renderTeam = (ids: string[], name: string, color: 'orange' | 'blue') => {
    const members = new Set(ids)
    return <section className={`team-card ${color}`}><h2 className="guest-team-heading">{name}</h2>
      {catalog.filter((player) => members.has(player.id)).map((player) =>
        <div className="team-player" key={player.id}><span className="team-player-detail"><i aria-hidden="true" style={{ backgroundColor: player.color }}>{player.icon}</i>{player.name}</span></div>
      )}
    </section>
  }

  return <section className="match-flow"><section className="panel callup">
    <div className="panel-heading">
      <div><p className="eyebrow">1 · CONVOCATORIA</p><h2>¿Quiénes vinieron?</h2><p className="callup-counter">{selected.size} de {catalog.length} confirmados</p></div>
      <button type="button" className="make-teams-button" disabled={pending || selected.size < 2} onClick={() => void makeTeams()}>{pending ? 'Armando equipos…' : 'Armar equipos →'}</button>
    </div>
    <div className="callup-group-chips">
      {catalog.map((player) => <button type="button" aria-pressed={selected.has(player.id)} disabled={pending || (selected.size >= 32 && !selected.has(player.id))} className={selected.has(player.id) ? 'player-chip selected' : 'player-chip'} key={player.id} onClick={() => select(player.id)}>
        <span aria-hidden="true" style={{ backgroundColor: player.color }}>{player.icon}</span>{player.name}
        {player.preferredPosition && <small>{positionLabel[player.preferredPosition]}</small>}
      </button>)}
    </div>
    {!catalog.length && <p className="muted">El plantel todavía no tiene jugadores activos.</p>}
    {error && <p className="detail-error" role="alert">{error}</p>}
  </section>
  {proposal && <div role="region" aria-label="Equipos propuestos">
    <div className="versus">{renderTeam(proposal.teamOne, 'Equipo Claro', 'orange')}<div className="vs" aria-hidden="true">VS</div>{renderTeam(proposal.teamTwo, 'Equipo Oscuro', 'blue')}</div>
    {proposal.unassigned && <p className="unassigned">Sin asignar: <strong>{catalog.find((player) => player.id === proposal.unassigned)?.name}</strong></p>}
  </div>}
  </section>
}
