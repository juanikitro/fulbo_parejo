import { useEffect, useState } from 'react'
import { AdminRequestError, adminRequest } from '../admin/api'
import { formatDate, metric, periodOptions, validAdminRange } from '../admin/metrics'
import type { AdminSummary, PeriodPreset } from '../admin/types'

type Section = 'summary' | 'adoption'
type Load = { key: string; state: 'ready'; summary: AdminSummary } | { key: string; state: 'denied' | 'error' }

const positionLabel: Record<string, string> = { goalkeeper: 'Arquero', defender: 'Defensor', midfielder: 'Mediocampista', forward: 'Delantero' }

type Definition = AdminSummary['definitions'][number]

function DefinitionNote({ definition }: { definition: Definition }) {
  const label = definition.kind === 'exact' ? 'Exacta' : definition.kind === 'inferred' ? 'Inferida' : 'No disponible'
  return <p className="admin-definition"><strong>{label}</strong>{definition.text}</p>
}

function Kpi({ label, value, hint, suffix = '', priority = false }: {
  label: string; value: number | null; hint: string; suffix?: string; priority?: boolean
}) {
  return (
    <article className={`admin-kpi${priority ? ' priority' : ''}`}>
      <p>{label}</p><strong>{metric(value, suffix)}</strong><small>{hint}</small>
    </article>
  )
}

function Signal({ label, value, detail, attention }: {
  label: string; value: number | null; detail: string; attention?: boolean
}) {
  return (
    <article className={`admin-signal${attention ? ' attention' : ''}`}>
      <div><p>{label}</p><small>{detail}</small></div><strong>{metric(value)}</strong>
    </article>
  )
}

const seriesFields = [
  ['users', 'Altas'], ['rosters', 'Planteles'], ['players', 'Jugadores'], ['matches', 'Partidos creados'],
  ['completed', 'Resultados registrados'], ['invitationsAccepted', 'Invitaciones aceptadas'],
] as const

function Chart({ series }: Pick<AdminSummary, 'series'>) {
  const max = Math.max(1, ...series.flatMap((day) => seriesFields.map(([field]) => day[field])))
  const start = Date.parse(series[0]?.date ?? '')
  const span = Date.parse(series.at(-1)?.date ?? '') - start
  const x = (date: string) => span ? 4 + (Date.parse(date) - start) / span * 92 : 50
  const y = (count: number) => 92 - count / max * 82
  return (
    <section className="panel admin-chart" aria-labelledby="admin-series-title">
      <div className="panel-heading"><div><p className="eyebrow">EVOLUCIÓN</p><h2 id="admin-series-title">Registros por día</h2></div></div>
      {series.length ? <>
        <svg viewBox="0 0 100 100" aria-hidden="true" preserveAspectRatio="none">
          {seriesFields.map(([field], index) => series.length === 1
            ? <circle key={field} className={`admin-series-point line-${index}`} cx="50" cy={y(series[0][field])} r="1.5" />
            : <polyline key={field} className={`admin-line line-${index}`} points={series.map((entry) => `${x(entry.date)},${y(entry[field])}`).join(' ')} />)}
        </svg>
        <ul className="admin-legend">{seriesFields.map(([field, label], index) => <li key={field}><i className={`line-${index}`} />{label}</li>)}</ul>
        <details><summary>Ver datos por fecha</summary><ul>
          {series.map((entry) => <li key={entry.date}>{formatDate(entry.date)}: {seriesFields.map(([field, label]) => `${label}: ${entry[field]}`).join(' · ')}.</li>)}
        </ul></details>
      </> : <p className="muted">No hay actividad persistida en este período.</p>}
    </section>
  )
}

export function AdminOverview({ summary }: { summary: AdminSummary }) {
  const k = summary.kpis
  return <>
    <section className="admin-executive-overview" aria-labelledby="admin-overview-title">
      <div><p className="eyebrow">PANORAMA EJECUTIVO</p><h2 id="admin-overview-title">Estado del producto</h2></div>
      <div className="admin-executive-grid">
        <section className="admin-primary-kpis" aria-label="Indicadores principales">
          <Kpi priority label="Usuarios registrados" value={k.registeredUsers} hint={`${metric(k.registeredUsersInPeriod)} altas en el período`} />
          <Kpi priority label="Planteles" value={k.rosters} hint={`${metric(k.rostersCreated)} creados en el período`} />
          <Kpi priority label="Partidos completos" value={k.completedMatches} hint={`De ${metric(k.matchesCreated)} creados en el período`} />
          <Kpi priority label="Finalización" value={k.completionRate} suffix="%" hint="De los partidos del período" />
        </section>
        <aside className="admin-signals" aria-label="Señales operativas">
          <div><p className="eyebrow">SEÑALES OPERATIVAS</p><h3>Para seguir de cerca</h3></div>
          <Signal label="Invitaciones pendientes" value={k.pending} detail="Creadas en el período" attention />
          <Signal label="Partidos sin resultado" value={summary.distributions.results.withoutResult} detail="En todo el historial" attention />
          <Signal label="Jugadores archivados" value={k.archivedPlayers} detail="En todos los planteles" />
        </aside>
      </div>
    </section>
    <section className="admin-secondary-metrics" aria-labelledby="admin-secondary-metrics-title">
      <div><p className="eyebrow">CONTEXTO DEL PERÍODO</p><h2 id="admin-secondary-metrics-title">Indicadores de soporte</h2></div>
      <div className="admin-kpis">
        <Kpi label="Últimos accesos" value={k.recentSignIns} hint="Cuentas cuyo último acceso fue en el período" />
        <Kpi label="Jugadores activos" value={k.activePlayers} hint={`${metric(k.playersPerRoster)} por plantel (histórico)`} />
        <Kpi label="Partidos creados" value={k.matchesCreated} hint={`${metric(k.confirmedMatches)} en estado confirmado`} />
        <Kpi label="Invitaciones" value={k.invitationsCreated} hint={`${metric(k.accepted)} aceptadas · ${metric(k.expired)} vencidas`} />
        <Kpi label="Tamaño de equipo" value={k.averageTeamSize} hint="Promedio de partidos creados" />
      </div>
    </section>
    <Chart series={summary.series} />
    <section className="panel">
      <p className="eyebrow">ALCANCE DE LOS DATOS</p><h2>Cómo leer este tablero</h2>
      <div className="admin-definitions">{summary.definitions.map((definition) => <DefinitionNote key={definition.text} definition={definition} />)}</div>
    </section>
  </>
}

function Adoption({ summary }: { summary: AdminSummary }) {
  const { adoption, distributions } = summary
  const rows = [
    ['Cuentas registradas', adoption.registered], ['Planteles registrados', adoption.rosterActivity],
    ['Planteles con jugador', adoption.rosterWithPlayer], ['Planteles con partido', adoption.rosterWithMatch],
    ['Planteles con resultado', adoption.rosterWithResult],
  ] as const
  return (
    <section className="admin-grid" aria-label="Uso histórico">
      <section className="panel">
        <p className="eyebrow">ACTIVIDAD INFERIDA · HISTÓRICO</p><h2>Indicadores de adopción</h2>
        <p className="muted">Las cuentas y los planteles son grupos distintos. No se atribuyen partidos ni resultados a personas.</p>
        <ul className="admin-compact-list">{rows.map(([label, count]) => <li key={label}>{label}<b>{metric(count)}</b></li>)}</ul>
      </section>
      <section className="panel">
        <p className="eyebrow">PLANTELES</p><h2>Jugadores activos por plantel</h2>
        <ul className="admin-compact-list">{distributions.playersPerRoster.map(({ label, count }) => <li key={label}>{label}<b>{metric(count)}</b></li>)}</ul>
      </section>
      <section className="panel">
        <p className="eyebrow">JUGADORES</p><h2>Posiciones y rendimiento</h2>
        <ul className="admin-compact-list">
          {distributions.positions.map(({ position, count }) => <li key={position}>{positionLabel[position]}<b>{metric(count)}</b></li>)}
          <li>Sin posición<b>{metric(distributions.withoutPosition)}</b></li>
        </ul>
        <h3>Evaluaciones registradas</h3>
        <ul className="admin-compact-list">{distributions.performance.map(({ label, count }) => <li key={label}>{label}<b>{metric(count)}</b></li>)}</ul>
      </section>
      <section className="panel">
        <p className="eyebrow">PARTIDOS</p><h2>Escala y operación</h2>
        <ul className="admin-compact-list">
          {distributions.ratingScale.map(({ scale, count }) => <li key={scale}>Elo {scale}<b>{metric(count)}</b></li>)}
          <li>Con resultado<b>{metric(distributions.results.withResult)}</b></li>
          <li>Sin resultado<b>{metric(distributions.results.withoutResult)}</b></li>
          <li>Confirmados hace más de 7 días<b>{metric(distributions.results.staleConfirmed)}</b></li>
        </ul>
      </section>
    </section>
  )
}

export default function AdminPage({ onExit }: { onExit: () => void }) {
  const [section, setSection] = useState<Section>('summary')
  const [preset, setPreset] = useState<PeriodPreset>('30d')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [revision, refresh] = useState(0)
  const [load, setLoad] = useState<Load>()
  const ready = validAdminRange(preset, from, to)
  const requestFrom = preset === 'custom' ? from : undefined
  const requestTo = preset === 'custom' ? to : undefined
  const requestKey = JSON.stringify([preset, requestFrom, requestTo, revision])
  const current = load?.key === requestKey ? load : undefined

  useEffect(() => {
    if (!ready) return
    let active = true
    void adminRequest('summary', { preset, from: requestFrom, to: requestTo }).then((summary) => {
      if (active) setLoad({ key: requestKey, state: 'ready', summary })
    }).catch((error: unknown) => {
      if (active) setLoad({ key: requestKey, state: error instanceof AdminRequestError && error.kind === 'denied' ? 'denied' : 'error' })
    })
    return () => { active = false }
  }, [preset, ready, requestFrom, requestKey, requestTo])

  return (
    <main className="admin-page">
      <header className="admin-header">
        <div><p className="eyebrow">TABLERO INTERNO · SOLO LECTURA</p><h1>Administración</h1></div>
        <button type="button" onClick={onExit}>Volver a Fulbo Parejo</button>
      </header>
      {current?.state === 'denied' ? (
        <section className="panel admin-access-message" role="status">
          <h2>No tenés permiso para acceder a esta sección</h2>
          <p>No se cargaron datos administrativos.</p>
        </section>
      ) : <>
        <section className="admin-filters" aria-label="Filtros del tablero">
          <label>Período<select value={preset} onChange={(event) => { setPreset(event.target.value as PeriodPreset); refresh((value) => value + 1) }}>{periodOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>
          {preset === 'custom' && <>
            <label>Desde (incluido)<input type="date" value={from} onChange={(event) => { setFrom(event.target.value); refresh((value) => value + 1) }} /></label>
            <label>Hasta (no incluido)<input type="date" value={to} onChange={(event) => { setTo(event.target.value); refresh((value) => value + 1) }} /></label>
          </>}
        </section>
        {!ready ? <p className="admin-state" role="status">Elegí dos fechas en orden para consultar el tablero.</p>
          : !current ? <p className="admin-state" role="status">Verificando el permiso y cargando el tablero…</p>
            : current.state === 'error' ? <section className="panel admin-access-message" role="status">
              <h2>No se pudo cargar el tablero</h2>
              <p>No hay datos disponibles para esta consulta.</p>
              <button type="button" onClick={() => refresh((value) => value + 1)}>Reintentar</button>
            </section>
              : current.state === 'ready' && <>
                <p className="muted">{current.summary.range.label} · datos actualizados al consultar</p>
                <nav className="admin-nav" aria-label="Secciones administrativas">
                  <button type="button" aria-pressed={section === 'summary'} onClick={() => setSection('summary')}>Resumen</button>
                  <button type="button" aria-pressed={section === 'adoption'} onClick={() => setSection('adoption')}>Uso</button>
                </nav>
                {section === 'summary' ? <AdminOverview summary={current.summary} /> : <Adoption summary={current.summary} />}
              </>}
      </>}
    </main>
  )
}
