import { useId, useState } from 'react'
import type { ChemistryPair } from '../domain/chemistry'
import type { GuestMatchProposal } from '../domain/matchGuests'
import { buildPublicLineup, buildPublicReading, formatMatchHeader, type MatchDetails } from '../domain/publicMatch'
import type { MatchProposal } from '../domain/types'
import { formatMatchShareText } from '../lib/matchShare'
import { publicMatchApi } from '../lib/publicMatchApi'
import { publicMatchUrl } from '../lib/publicMatchRoute'
import './publicMatch.css'

export const emptyMatchDetails: MatchDetails = { venue: '', date: '', time: '' }

// Optional venue and kickoff for the match being organised. They feed the header of the
// shared image, the share text and the public page.
export function MatchDetailsFields({ details, onChange }: { details: MatchDetails; onChange: (details: MatchDetails) => void }) {
  const id = useId()
  const header = formatMatchHeader(details)
  return <fieldset className="match-details">
    <legend>Cancha y horario <small>opcional</small></legend>
    <div className="match-details-fields">
      <label htmlFor={`${id}-venue`}>Cancha<input id={`${id}-venue`} type="text" maxLength={60} autoComplete="off" placeholder="El Globito" value={details.venue} onChange={(event) => onChange({ ...details, venue: event.target.value })} /></label>
      <label htmlFor={`${id}-date`}>Día<input id={`${id}-date`} type="date" value={details.date} onChange={(event) => onChange({ ...details, date: event.target.value })} /></label>
      <label htmlFor={`${id}-time`}>Hora<input id={`${id}-time`} type="time" step={300} value={details.time} onChange={(event) => onChange({ ...details, time: event.target.value })} /></label>
    </div>
    {header && <p className="match-details-preview" aria-live="polite"><span aria-hidden="true">📍</span> {header}</p>}
  </fieldset>
}

type SharedLink = { token: string; url: string; expiresAt: string; fingerprint: string }

const expiryLabel = (expiresAt: string) => {
  const date = new Date(expiresAt)
  return Number.isNaN(date.getTime()) ? '' : ` Vence el ${date.toLocaleDateString('es-AR', { day: 'numeric', month: 'numeric' })}.`
}

export function PublicMatchLink({ rosterId, match, chemistryPairs, details, onMessage }: {
  rosterId: string
  match: MatchProposal | GuestMatchProposal
  chemistryPairs: readonly ChemistryPair[]
  details: MatchDetails
  onMessage: (message: string) => void
}) {
  const [busy, setBusy] = useState(false)
  const [link, setLink] = useState<SharedLink | null>(null)
  const lineup = buildPublicLineup(match)
  const fingerprint = JSON.stringify([lineup, details])
  const stale = link !== null && link.fingerprint !== fingerprint
  const header = formatMatchHeader(details)

  const create = async () => {
    setBusy(true)
    try {
      const created = await publicMatchApi.create(rosterId, details, lineup, buildPublicReading(match, chemistryPairs))
      setLink({ ...created, url: publicMatchUrl(window.location.origin, created.token), fingerprint })
    } catch (error) {
      onMessage(error instanceof Error ? error.message : 'No se pudo crear el link del partido.')
    } finally { setBusy(false) }
  }
  const copy = async (url: string) => {
    try { await navigator.clipboard.writeText(url); onMessage('Link copiado. Pegalo en el grupo.') }
    catch { onMessage('No se pudo copiar: mantené apretado el link para copiarlo.') }
  }
  const share = async (url: string) => {
    const [one, two] = lineup.teams
    const text = formatMatchShareText(one, two, undefined, { header })
    if (navigator.share) {
      try { await navigator.share({ title: header || 'Partido armado', text, url }); return }
      catch (error) { if (error instanceof DOMException && error.name === 'AbortError') return }
    }
    await copy(url)
  }
  const revoke = async (token: string) => {
    setBusy(true)
    try {
      await publicMatchApi.revoke(token)
      setLink(null)
      onMessage('Link desactivado: ya nadie puede abrirlo.')
    } catch (error) {
      onMessage(error instanceof Error ? error.message : 'No se pudo desactivar el link.')
    } finally { setBusy(false) }
  }

  return <div className="public-link">
    {!link || stale ? <>
      <button type="button" className="public-link-create" disabled={busy} onClick={() => void create()}>
        <span aria-hidden="true">🔗</span>{busy ? 'Creando link…' : stale ? 'Crear link nuevo' : 'Crear link del partido'}
      </button>
      <p className="public-link-note">{stale
        ? 'Cambiaste equipos, cancha u horario: el link anterior muestra la versión vieja.'
        : 'Una página sin login con los equipos, la cancha y la lectura del partido. Nunca muestra valoraciones.'}</p>
    </> : <>
      <label className="public-link-url">Link del partido<input readOnly value={link.url} onFocus={(event) => event.currentTarget.select()} /></label>
      <div className="public-link-actions">
        <button type="button" disabled={busy} onClick={() => void share(link.url)}>Compartir link ↗</button>
        <button type="button" disabled={busy} onClick={() => void copy(link.url)}>Copiar</button>
        <a href={link.url} target="_blank" rel="noopener noreferrer">Ver página</a>
        <button type="button" className="public-link-revoke" disabled={busy} onClick={() => void revoke(link.token)}>Desactivar</button>
      </div>
      <p className="public-link-note">Cualquiera con el link ve sólo los nombres del partido.{expiryLabel(link.expiresAt)}</p>
    </>}
  </div>
}
