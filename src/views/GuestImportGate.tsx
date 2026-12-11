import { useCallback, useEffect, useRef, useState } from 'react'
import { browserStorage } from '../lib/demoRepository'
import { discardGuestRoster, readImportJournal, runGuestImport } from '../lib/guestImport'
import { GUEST_ROSTER_NAME, type GuestRepository } from '../lib/guestMode'
import { findExistingRosterId, importGuestRoster, saveActiveRosterId } from '../lib/repository'
import { GuestImportScreen, type GuestImportState } from './GuestMode'

export type GuestImportOutcome = { kind: 'imported'; rosterId: string; players: number } | { kind: 'discarded' } | { kind: 'later' }

const reason = (error: unknown) => error instanceof Error ? error.message : 'No se pudo guardar tu plantel de prueba.'

/** Shown after login while this browser still holds a guest roster: imports it, asks, or reports a failure. */
export default function GuestImportGate({ userId, guest, onDone }: { userId: string; guest: GuestRepository; onDone: (outcome: GuestImportOutcome) => void }) {
  const [state, setState] = useState<GuestImportState>({ step: 'checking' })
  const [existing, setExisting] = useState(false)
  const running = useRef(false)
  const live = useRef(true)
  useEffect(() => { live.current = true; return () => { live.current = false } }, [])

  const importNow = useCallback(async (hasRosters: boolean) => {
    if (running.current) return
    running.current = true
    setState({ step: 'importing' })
    try {
      const result = await runGuestImport({ storage: browserStorage(), guest, userId, rosterName: hasRosters ? GUEST_ROSTER_NAME : 'Mi plantel', importRoster: importGuestRoster })
      // Opening the imported roster is a convenience; the import itself already succeeded.
      if (result) await saveActiveRosterId(userId, result.rosterId).catch(() => undefined)
      if (live.current) onDone(result ? { kind: 'imported', ...result } : { kind: 'later' })
    } catch (error) {
      if (live.current) setState({ step: 'failed', error: reason(error) })
    } finally { running.current = false }
  }, [guest, onDone, userId])

  const check = useCallback(async () => {
    setState({ step: 'checking' })
    // An unfinished import of this account resumes with its own ids, before its roster counts as "existing".
    if (readImportJournal(browserStorage())?.userId === userId) { await importNow(false); return }
    try {
      const hasRosters = Boolean(await findExistingRosterId(userId))
      if (!live.current) return
      setExisting(hasRosters)
      if (hasRosters) setState({ step: 'ask' })
      else await importNow(false)
    } catch {
      if (live.current) setState({ step: 'failed', error: 'No pudimos conectarnos con tu cuenta. Revisá tu conexión.' })
    }
  }, [importNow, userId])

  const started = useRef(false)
  useEffect(() => {
    if (started.current) return
    started.current = true
    void check()
  }, [check])

  return <main className="app-shell">
    <header className="topbar"><div className="topbar-brand"><h1>Fulbo<em>Parejo</em></h1></div></header>
    <GuestImportScreen state={state} playerCount={guest.countPlayers()}
      onImport={() => void importNow(existing)}
      onRetry={() => void check()}
      onLater={() => onDone({ kind: 'later' })}
      onDiscard={() => { discardGuestRoster(browserStorage(), guest); onDone({ kind: 'discarded' }) }} />
  </main>
}
