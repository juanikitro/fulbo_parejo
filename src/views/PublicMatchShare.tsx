import { useId, useState } from 'react'
import type { ChemistryPair } from '../domain/chemistry'
import type { GuestMatchProposal } from '../domain/matchGuests'
import { buildPublicLineup, buildPublicReading, formatMatchHeader, type MatchDetails, type PublicLineup, type PublicReading } from '../domain/publicMatch'
import type { MatchForecast } from '../domain/ratingExplanation'
import type { MatchProposal } from '../domain/types'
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

type CreateLink = typeof publicMatchApi.create

/**
 * Creates the link; a reading with a favourite is retried once without it, so sharing keeps
 * working against a database that predates 20261212160000_public_match_favourite.sql.
 */
export async function createLinkWithFallback(create: CreateLink, rosterId: string, details: MatchDetails, lineup: PublicLineup, reading: PublicReading) {
  try { return await create(rosterId, details, lineup, reading) }
  catch (error) {
    if (!('favourite' in reading)) throw error
    const { favourite: _dropped, ...previous } = reading
    return create(rosterId, details, lineup, previous)
  }
}

// The single share action of the match: it shares the teams image and, when the user can publish
// the match, creates (or reuses) the public link and writes it into the share text. Without a
// roster (guest mode) or permission it shares only the image.
export function MatchShare({ rosterId, match, chemistryPairs, details, forecast, onShare, onMessage }: {
  rosterId?: string
  /** Pre-match forecast; the link stores only its favourite bucket. Null or absent: no favourite. */
  forecast?: MatchForecast | null
  match: MatchProposal | GuestMatchProposal
  chemistryPairs: readonly ChemistryPair[]
  details: MatchDetails
  onShare: (link?: string) => Promise<void>
  onMessage: (message: string) => void
}) {
  const [busy, setBusy] = useState(false)
  const [link, setLink] = useState<SharedLink | null>(null)
  const lineup = buildPublicLineup(match)
  const fingerprint = JSON.stringify([lineup, details])
  const current = link !== null && link.fingerprint === fingerprint ? link : null

  const share = async () => {
    setBusy(true)
    try {
      let url = current?.url
      if (rosterId && !url) {
        try {
          const created = await createLinkWithFallback(publicMatchApi.create, rosterId, details, lineup, buildPublicReading(match, chemistryPairs, forecast ?? null))
          url = publicMatchUrl(window.location.origin, created.token)
          setLink({ ...created, url, fingerprint })
        } catch (error) {
          onMessage(error instanceof Error ? `${error.message} Compartimos sólo la imagen.` : 'No se pudo crear el link: compartimos sólo la imagen.')
        }
      }
      await onShare(url)
    } finally { setBusy(false) }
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
    <button type="button" className="public-link-create" disabled={busy} onClick={() => void share()}>
      <span aria-hidden="true">↗</span>{busy ? 'Preparando…' : 'Compartir'}
    </button>
    {current ? <>
      <p className="public-link-note">Link del partido: <a href={current.url} target="_blank" rel="noopener noreferrer">{current.url}</a>. Cualquiera con el link ve sólo los nombres.{expiryLabel(current.expiresAt)}</p>
      <button type="button" className="public-link-revoke" disabled={busy} onClick={() => void revoke(current.token)}>Desactivar link</button>
    </> : <p className="public-link-note">{rosterId
      ? 'Comparte la imagen de los equipos con el link del partido: una página sin login que nunca muestra valoraciones.'
      : 'Comparte la imagen de los equipos.'}</p>}
  </div>
}
