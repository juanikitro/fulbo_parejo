import { useEffect, useRef, useState } from 'react'
import { AdminRequestError, adminRequest } from '../admin/api'
import { adminInterval, formatDate, metric, periodOptions, validAdminRange } from '../admin/metrics'
import type { AdminDetailPage, AdminDetailRow, AdminDirectoryPage, AdminDirectoryRow, AdminPageInfo, AdminResource, AdminSummary, PeriodPreset } from '../admin/types'

type Section = 'summary' | 'adoption' | AdminResource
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

const directoryLabels: Record<AdminResource, string> = {
  users: 'Usuarios', rosters: 'Planteles', matches: 'Partidos', invitations: 'Invitaciones',
}
const groupLabels: Record<string, string> = {
  technical: 'Planteles como cuerpo técnico', owner: 'Propietario', staff: 'Cuerpo técnico',
  players: 'Jugadores', matches: 'Partidos del plantel', teamOne: 'Equipo 1', teamTwo: 'Equipo 2',
}
const stateLabels: Record<string, string> = {
  accepted: 'Aceptada', pending: 'Pendiente', expired: 'Vencida', completed: 'Completo', confirmed: 'Confirmado',
}
const outcomeLabels: Record<string, string> = { draw: 'Empate', team_one: 'Ganó el equipo 1', team_two: 'Ganó el equipo 2' }
const adminDate = (date?: string | null) => date ? formatDate(date.slice(0, 10)) : 'Sin fecha'
const displayStatus = (state: string | null) => state ? stateLabels[state] ?? 'Sin estado' : 'Sin estado'

type DirectoryLoad<T> = { key: string; data: T } | { key: string; problem: AdminRequestError['kind'] }
const adminProblem = (error: unknown) => error instanceof AdminRequestError ? error.kind : 'unavailable'
function DirectoryProblem({ problem, onRetry }: { problem: AdminRequestError['kind']; onRetry: () => void }) {
  return <div role="status">
    <p>{problem === 'denied' ? 'No tenés permiso para acceder a esta sección.'
      : problem === 'not_found' ? 'El registro no está disponible.'
        : problem === 'invalid_request' ? 'La consulta no es válida.' : 'No se pudieron cargar los datos.'}</p>
    {problem === 'unavailable' && <button type="button" onClick={onRetry}>Reintentar</button>}
  </div>
}

function Pager({ data, onPage, label }: { data: AdminPageInfo; onPage: (page: number) => void; label: string }) {
  return <nav className="admin-pager" aria-label={label}>
    <span>Página {data.page}</span>
    <button type="button" disabled={data.page === 1} onClick={() => onPage(data.page - 1)}>Anterior</button>
    <button type="button" disabled={!data.hasMore} onClick={() => onPage(data.page + 1)}>Siguiente</button>
    {data.truncated && <p className="muted">Se alcanzó el límite de páginas de esta consulta.</p>}
  </nav>
}

function directoryCopy(row: AdminDirectoryRow): { title: string; lines: string[] } {
  if ('email' in row) return {
    title: row.name ?? row.email ?? 'Cuenta sin nombre',
    lines: [row.name && row.email ? row.email : '', `Alta: ${adminDate(row.createdAt)} · Último acceso: ${adminDate(row.lastSignInAt)}`],
  }
  if ('owner' in row) return {
    title: row.name ?? 'Plantel sin nombre', lines: [`Propietario: ${row.owner ?? 'Sin dato'} · Actualizado: ${adminDate(row.updatedAt)}`],
  }
  if ('creator' in row) return {
    title: row.roster ?? 'Plantel no disponible',
    lines: [`${displayStatus(row.status)} · Creador: ${row.creator ?? 'Sin dato'}`, `Creada: ${adminDate(row.createdAt)} · Vence: ${adminDate(row.expiresAt)}`, row.acceptedAt ? `Aceptada: ${adminDate(row.acceptedAt)}` : ''],
  }
  return {
    title: `${row.roster ?? 'Plantel no disponible'} · ${adminDate(row.createdAt)}`,
    lines: [`${displayStatus(row.status)} · ${metric(row.teamSize)} por equipo · Escala Elo ${metric(row.ratingScale)}`,
      row.outcome ? `${outcomeLabels[row.outcome] ?? 'Resultado registrado'}${row.margin === null ? '' : ` · Diferencia: ${row.margin}`}` : 'Sin resultado'],
  }
}

function detailCopy(row: AdminDetailRow) {
  const text = [row.label, row.date ? adminDate(row.date) : null, row.status ? displayStatus(row.status) : null]
  if ('position' in row) text.push(row.position ? positionLabel[row.position] ?? 'Sin posición' : 'Sin posición')
  if (row.archived) text.push('Archivado')
  if ('outcome' in row) text.push(row.outcome ? outcomeLabels[row.outcome] ?? 'Resultado registrado' : 'Sin resultado')
  // These two historical values are authorized only in the detail of a specific match.
  if ('ratingOffset' in row) text.push(`Ajuste Elo: ${metric(row.ratingOffset)}`)
  if ('performance' in row) text.push(`Rendimiento: ${metric(row.performance)}`)
  return text.filter(Boolean).join(' · ') || 'Sin dato'
}

function DirectoryDetail({ resource, id, onClose }: { resource: Exclude<AdminResource, 'invitations'>; id: string; onClose: () => void }) {
  const [page, setPage] = useState(1)
  const [revision, refresh] = useState(0)
  const [load, setLoad] = useState<DirectoryLoad<AdminDetailPage>>()
  const heading = useRef<HTMLHeadingElement>(null)
  const key = `${id}:${page}:${revision}`
  const current = load?.key === key ? load : undefined
  useEffect(() => { heading.current?.focus() }, [id])
  useEffect(() => {
    let active = true
    void adminRequest('directory-detail', { resource, id, page }).then((data) => {
      if (active) setLoad({ key, data })
    }).catch((error: unknown) => { if (active) setLoad({ key, problem: adminProblem(error) }) })
    return () => { active = false }
  }, [resource, id, page, key])

  return <section className="panel admin-directory-detail" aria-labelledby="directory-detail-heading">
    <header><h3 tabIndex={-1} ref={heading} id="directory-detail-heading">Detalle protegido</h3><button type="button" onClick={onClose}>Cerrar detalle</button></header>
    {!current ? <p role="status">Cargando detalle…</p> : 'problem' in current
      ? <DirectoryProblem problem={current.problem} onRetry={() => refresh((value) => value + 1)} />
      : <>
        {current.data.title && <p>{current.data.title}</p>}
        <div className="admin-directory-groups">{current.data.groups.map((group) => <section key={group.kind}>
          <h4>{groupLabels[group.kind]}</h4>
          {group.items.length ? <ul>{group.items.map((item, index) => <li key={index}>{detailCopy(item)}</li>)}</ul> : <p className="muted">Sin registros en esta página.</p>}
        </section>)}</div>
        <Pager data={current.data} onPage={setPage} label="Páginas del detalle" />
      </>}
  </section>
}

function AdminDirectory({ resource, range }: { resource: AdminResource; range: { from?: string; to?: string } }) {
  const [page, setPage] = useState(1)
  const [revision, refresh] = useState(0)
  const [status, setStatus] = useState('')
  const [ratingScale, setRatingScale] = useState('')
  const [teamSize, setTeamSize] = useState('')
  const [load, setLoad] = useState<DirectoryLoad<AdminDirectoryPage>>()
  const [detail, setDetail] = useState<string | null>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const { from, to } = range
  const key = JSON.stringify([resource, page, revision, status, ratingScale, teamSize, from, to])
  const current = load?.key === key ? load : undefined
  const reset = () => { setDetail(null); setPage(1); refresh((value) => value + 1) }
  useEffect(() => {
    let active = true
    void adminRequest('directory', {
      resource, page, status: status || undefined, from, to,
      ratingScale: ratingScale ? Number(ratingScale) : undefined, teamSize: teamSize ? Number(teamSize) : undefined,
    }).then((data) => { if (active) setLoad({ key, data }) })
      .catch((error: unknown) => { if (active) setLoad({ key, problem: adminProblem(error) }) })
    return () => { active = false }
  }, [resource, page, status, ratingScale, teamSize, from, to, key])

  return <section className="panel admin-directory" aria-labelledby="admin-directory-title">
    <h2 id="admin-directory-title">{directoryLabels[resource]}</h2>
    {(resource === 'matches' || resource === 'invitations') && <div className="admin-filters">
      <label>Estado<select value={status} onChange={(event) => { setStatus(event.target.value); reset() }}>
        <option value="">Todos</option>
        {(resource === 'matches' ? ['confirmed', 'completed'] : ['accepted', 'pending', 'expired']).map((value) => <option key={value} value={value}>{stateLabels[value]}</option>)}
      </select></label>
      {resource === 'matches' && <>
        <label>Escala<select value={ratingScale} onChange={(event) => { setRatingScale(event.target.value); reset() }}>
          <option value="">Todas</option><option value="10">10</option><option value="100">100</option>
        </select></label>
        <label>Jugadores por equipo<select value={teamSize} onChange={(event) => { setTeamSize(event.target.value); reset() }}>
          <option value="">Todos</option>{[1, 2, 3, 4, 5, 6, 7, 8].map((size) => <option key={size} value={size}>{size}</option>)}
        </select></label>
      </>}
    </div>}
    {!current ? <p role="status">Cargando listado…</p> : 'problem' in current
      ? <DirectoryProblem problem={current.problem} onRetry={() => refresh((value) => value + 1)} />
      : <>
        {current.data.items.length ? <ul className="admin-directory-list">{current.data.items.map((row) => {
          const { title, lines } = directoryCopy(row)
          return <li key={row.id}><div><strong>{title}</strong>{lines.filter(Boolean).map((line) => <small key={line}>{line}</small>)}</div>
            {resource !== 'invitations' && <button type="button" aria-label={`Ver detalle: ${title}`} onClick={(event) => {
              trigger.current = event.currentTarget
              setDetail(row.id)
            }}>Ver detalle</button>}
          </li>
        })}</ul> : <p role="status">No hay registros para esta consulta.</p>}
        <Pager data={current.data} onPage={(next) => { setDetail(null); setPage(next); refresh((value) => value + 1) }} label="Páginas del listado" />
        {detail && resource !== 'invitations' && <DirectoryDetail key={detail} resource={resource} id={detail} onClose={() => {
          setDetail(null); trigger.current?.focus()
        }} />}
      </>}
  </section>
}

export default function AdminPage({ onExit }: { onExit: () => void }) {
  const [section, setSection] = useState<Section>('summary')
  const [preset, setPreset] = useState<PeriodPreset>('30d')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [access, setAccess] = useState<'allowed' | 'denied' | 'error'>()
  const [accessCheck, retryAccess] = useState(0)
  const [revision, refresh] = useState(0)
  const [load, setLoad] = useState<Load>()
  const ready = validAdminRange(preset, from, to)
  const requestFrom = preset === 'custom' ? from : undefined
  const requestTo = preset === 'custom' ? to : undefined
  const requestKey = JSON.stringify([preset, requestFrom, requestTo, revision])
  const current = load?.key === requestKey ? load : undefined
  const overview = section === 'summary' || section === 'adoption'
  const needsPeriod = overview || section === 'matches'
  const range = section === 'matches' ? adminInterval(preset, from, to) : {}

  useEffect(() => {
    let active = true
    void adminRequest('access').then((reply) => {
      if (active) setAccess(reply.isAdmin === true && reply.role === 'superadmin' ? 'allowed' : 'denied')
    }).catch((error: unknown) => {
      if (active) setAccess(adminProblem(error) === 'denied' ? 'denied' : 'error')
    })
    return () => { active = false }
  }, [accessCheck])

  useEffect(() => {
    if (!overview || !ready || access !== 'allowed') return
    let active = true
    void adminRequest('summary', { preset, from: requestFrom, to: requestTo }).then((summary) => {
      if (active) setLoad({ key: requestKey, state: 'ready', summary })
    }).catch((error: unknown) => {
      if (active) setLoad({ key: requestKey, state: adminProblem(error) === 'denied' ? 'denied' : 'error' })
    })
    return () => { active = false }
  }, [overview, ready, access, preset, requestFrom, requestKey, requestTo])

  return (
    <main className="admin-page">
      <header className="admin-header">
        <div><p className="eyebrow">TABLERO INTERNO · SOLO LECTURA</p><h1>Administración</h1></div>
        <button type="button" onClick={onExit}>Volver a Fulbo Parejo</button>
      </header>
      {access === 'denied' || (overview && current?.state === 'denied') ? (
        <section className="panel admin-access-message" role="status">
          <h2>No tenés permiso para acceder a esta sección</h2>
          <p>No se cargaron datos administrativos.</p>
        </section>
      ) : access === 'error' ? <section className="panel">
        <p role="status">No se pudo verificar el permiso.</p>
        <button type="button" onClick={() => { setAccess(undefined); retryAccess((value) => value + 1) }}>Reintentar</button>
      </section> : access !== 'allowed' ? <p className="admin-state" role="status">Verificando el permiso y cargando el tablero…</p> : <>
        <nav className="admin-nav" aria-label="Secciones administrativas">
          <button type="button" aria-pressed={section === 'summary'} onClick={() => { if (section !== 'summary') { setSection('summary'); refresh((value) => value + 1) } }}>Resumen</button>
          <button type="button" aria-pressed={section === 'adoption'} onClick={() => { if (section !== 'adoption') { setSection('adoption'); refresh((value) => value + 1) } }}>Uso</button>
          {(Object.keys(directoryLabels) as AdminResource[]).map((item) => <button type="button" key={item} aria-pressed={section === item} onClick={() => setSection(item)}>{directoryLabels[item]}</button>)}
        </nav>
        {needsPeriod && <section className="admin-filters" aria-label="Filtros de período">
          <label>Período<select value={preset} onChange={(event) => { setPreset(event.target.value as PeriodPreset); refresh((value) => value + 1) }}>{periodOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>
          {preset === 'custom' && <>
            <label>Desde (incluido)<input type="date" value={from} onChange={(event) => { setFrom(event.target.value); refresh((value) => value + 1) }} /></label>
            <label>Hasta (no incluido)<input type="date" value={to} onChange={(event) => { setTo(event.target.value); refresh((value) => value + 1) }} /></label>
          </>}
        </section>}
        {needsPeriod && !ready ? <p className="admin-state" role="status">Elegí dos fechas en orden para consultar el tablero.</p>
          : overview ? !current ? <p className="admin-state" role="status">Cargando el tablero…</p>
            : current.state === 'error' ? <section className="panel admin-access-message" role="status">
              <h2>No se pudo cargar el tablero</h2>
              <p>No hay datos disponibles para esta consulta.</p>
              <button type="button" onClick={() => refresh((value) => value + 1)}>Reintentar</button>
            </section> : current.state === 'ready' && <>
              <p className="muted">{current.summary.range.label} · datos actualizados al consultar</p>
              {section === 'summary' ? <AdminOverview summary={current.summary} /> : <Adoption summary={current.summary} />}
            </>
          : <AdminDirectory key={`${section}:${range.from ?? ''}:${range.to ?? ''}`} resource={section} range={range} />}
      </>}
    </main>
  )
}
