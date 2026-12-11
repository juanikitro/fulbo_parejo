import { useCallback, useEffect, useRef, useState } from 'react'
import { createPlayerLink, listPlayerAccounts, unlinkPlayerAccount } from '../lib/repository'
import { buildPlayerLinkUrl, buildWhatsAppPlayerLinkUrl, type PlayerAccountStatus } from '../lib/playerLink'
import '../playerCard.css'

type Props = { rosterId: string; player: { id: string; name: string; archived?: boolean } }

const errorText = (error: unknown, fallback: string) => error instanceof Error && error.message ? error.message : fallback
const day = (iso: string) => new Date(iso).toLocaleDateString('es-AR', { day: 'numeric', month: 'short' })

/** DT section of the player detail: link this Jugador to the player's own Google account. */
export default function PlayerAccountLink({ rosterId, player }: Props) {
  const [status, setStatus] = useState<PlayerAccountStatus | null | undefined>(undefined)
  const [link, setLink] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [copied, setCopied] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const live = useRef(true)

  const load = useCallback(async () => {
    try {
      const rows = await listPlayerAccounts(rosterId)
      if (live.current) setStatus(rows.find(({ playerId }) => playerId === player.id) ?? null)
    } catch (loadError) {
      if (live.current) { setStatus(null); setError(errorText(loadError, 'No se pudo leer la cuenta del jugador.')) }
    }
  }, [rosterId, player.id])

  useEffect(() => {
    live.current = true
    void load()
    return () => { live.current = false }
  }, [load])

  const generate = async () => {
    setBusy(true); setError(null); setCopied(false)
    try {
      const { token } = await createPlayerLink(player.id)
      if (!live.current) return
      setLink(buildPlayerLinkUrl(window.location.origin, window.location.pathname, token))
      await load()
    } catch (createError) {
      if (live.current) setError(errorText(createError, 'No se pudo generar el enlace.'))
    } finally { if (live.current) setBusy(false) }
  }

  const unlink = async () => {
    setBusy(true); setError(null)
    try {
      await unlinkPlayerAccount(player.id)
      if (!live.current) return
      setLink(null); setConfirming(false)
      await load()
    } catch (unlinkError) {
      if (live.current) setError(errorText(unlinkError, 'No se pudo desvincular la cuenta.'))
    } finally { if (live.current) setBusy(false) }
  }

  const copy = async () => {
    if (!link) return
    try { await navigator.clipboard.writeText(link); setCopied(true) } catch { setError('No se pudo copiar: mantené apretado el enlace para copiarlo.') }
  }

  const expired = status?.status === 'pending' && status.inviteExpiresAt !== null && Date.parse(status.inviteExpiresAt) <= Date.now()
  const linked = status?.status === 'linked'

  return <section className="account-link" aria-labelledby="account-link-title">
    <div className="account-link-heading">
      <h3 id="account-link-title">Cuenta del jugador</h3>
      {status !== undefined && <span className={`account-link-state ${linked ? 'is-linked' : status ? 'is-pending' : ''}`}>
        {linked ? 'Vinculada' : status ? expired ? 'Enlace vencido' : 'Enlace pendiente' : 'Sin vincular'}
      </span>}
    </div>
    {status === undefined ? <p className="muted" role="status">Cargando cuenta…</p>
      : linked ? <p className="account-link-copy"><strong>{status.displayName}</strong> ve su ficha, su evolución y sus partidos, y arma equipos como Jugador del plantel. No ve las medias del resto ni puede guardar partidos.</p>
      : <p className="account-link-copy">Mandale a {player.name} un enlace personal: entra con Google, ve su ficha, su evolución y sus partidos, y queda como Jugador del plantel para armar equipos.{status && !expired && status.inviteExpiresAt ? ` El enlace actual vence el ${day(status.inviteExpiresAt)}.` : ''}</p>}
    {link && <div className="account-link-share">
      <label className="account-link-url">Enlace para {player.name}<input readOnly value={link} onFocus={(event) => event.currentTarget.select()} /></label>
      <div className="account-link-actions">
        <a className="account-link-button primary" href={buildWhatsAppPlayerLinkUrl(link, player.name)} target="_blank" rel="noopener noreferrer">Enviar por WhatsApp</a>
        <button type="button" className="account-link-button" onClick={() => void copy()}>{copied ? 'Copiado' : 'Copiar enlace'}</button>
      </div>
    </div>}
    {status !== undefined && <div className="account-link-actions">
      {linked ? confirming
        ? <><button type="button" className="account-link-button danger" disabled={busy} onClick={() => void unlink()}>Sí, desvincular</button>
          <button type="button" className="account-link-button" disabled={busy} onClick={() => setConfirming(false)}>Cancelar</button></>
        : <button type="button" className="account-link-button" disabled={busy} onClick={() => setConfirming(true)}>Desvincular cuenta</button>
        : <>{!link && <button type="button" className="account-link-button primary" disabled={busy || player.archived} onClick={() => void generate()}>{busy ? 'Generando…' : status ? 'Generar otro enlace' : 'Generar enlace'}</button>}
          {status && <button type="button" className="account-link-button" disabled={busy} onClick={() => void unlink()}>Anular enlace</button>}</>}
    </div>}
    {player.archived && !linked && <p className="muted">Desarchivá al jugador para vincular su cuenta.</p>}
    {error && <p className="detail-error" role="alert">{error}</p>}
  </section>
}
