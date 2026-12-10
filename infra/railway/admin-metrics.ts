import { createClient } from "npm:@supabase/supabase-js@2.111.0";

type Action = "directory" | "directory-detail" | "access" | "summary" | "users" | "user-detail" | "rosters" | "roster-detail" | "matches" | "match-detail" | "invitations";
type Row = Record<string, unknown>;

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { ...corsHeaders, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
});

const asRows = (value: unknown): Row[] => Array.isArray(value) ? value as Row[] : [];
const day = (value: unknown) => typeof value === "string" ? value.slice(0, 10) : "";
const number = (value: unknown) => Number(value ?? 0);
const string = (value: unknown) => typeof value === "string" ? value : null;
const unique = <T>(values: T[]) => [...new Set(values)];
const displayName = (user: Row | undefined) => {
  const metadata = user?.user_metadata as Row | undefined;
  return string(metadata?.full_name) ?? string(metadata?.name) ?? null;
};
const statusForInvitation = (invitation: Row, now: number) => invitation.accepted_at ? "accepted" : new Date(String(invitation.expires_at)).getTime() <= now ? "expired" : "pending";
const inRange = (value: unknown, from: string | null, to: string | null) => {
  const valueDay = day(value);
  return Boolean(valueDay && (!from || valueDay >= from) && (!to || valueDay < to));
};
const pageOf = <T>(items: T[], page: number, pageSize: number) => ({ items: items.slice((page - 1) * pageSize, page * pageSize), page, pageSize, total: items.length, totalPages: Math.max(1, Math.ceil(items.length / pageSize)) });

async function loadAllUsers(admin: any) {
  const users: Row[] = [];
  for (let page = 1; page <= 20; page += 1) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 100 });
    if (error) throw error;
    users.push(...(data.users as Row[]));
    if (data.users.length < 100) break;
  }
  return users;
}

async function loadDataset(admin: any) {
  const [users, rosters, members, players, matches, participants, results, invitations] = await Promise.all([
    loadAllUsers(admin),
    admin.from("rosters").select("id, owner_id, name, created_at, updated_at"),
    admin.from("roster_members").select("roster_id, user_id, created_at"),
    admin.from("players").select("id, roster_id, name, archived_at, preferred_position, icon, color, base_rating, learned_rating, elo_seed, created_at, updated_at"),
    admin.from("matches").select("id, roster_id, team_size, status, rating_scale, created_at, updated_at"),
    admin.from("match_participants").select("match_id, player_id, team, ordinal, rating_offset, performance_rating"),
    admin.from("match_results").select("match_id, outcome, goal_difference, recorded_at"),
    admin.from("roster_invitations").select("id, roster_id, expires_at, accepted_at, accepted_by, created_by, created_at"),
  ]);
  for (const response of [rosters, members, players, matches, participants, results, invitations]) if (response.error) throw response.error;
  return { users, rosters: asRows(rosters.data), members: asRows(members.data), players: asRows(players.data), matches: asRows(matches.data), participants: asRows(participants.data), results: asRows(results.data), invitations: asRows(invitations.data) };
}

const summaryLimit = 2_000;
class IncompleteSummary extends Error {}

async function loadSummaryUsers(admin: any) {
  const users: Row[] = [];
  const seen = new Set<string>();
  const perPage = 100;
  let expectedTotal: number | undefined;
  for (let page = 1; page <= summaryLimit / perPage + 1; page += 1) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage });
    if (error || !Array.isArray(data?.users)) throw new IncompleteSummary();
    // Use the total when Auth reports it. Do not follow SDK link-derived page
    // indexes: the next request uses the explicit page number.
    if (Number.isSafeInteger(data.total) && data.total > 0) {
      if (data.total > summaryLimit || (expectedTotal !== undefined && data.total !== expectedTotal)) throw new IncompleteSummary();
      expectedTotal = data.total;
    }
    for (const user of data.users) {
      if (typeof user.id !== "string" || seen.has(user.id)) throw new IncompleteSummary();
      seen.add(user.id);
      users.push({ created_at: user.created_at, last_sign_in_at: user.last_sign_in_at });
    }
    if (users.length > summaryLimit || (expectedTotal !== undefined && users.length > expectedTotal)) throw new IncompleteSummary();
    if (expectedTotal === users.length) return users;
    if (data.users.length < perPage) {
      if (expectedTotal !== undefined) throw new IncompleteSummary();
      return users;
    }
  }
  throw new IncompleteSummary();
}

async function loadSummaryDataset(admin: any) {
  const rows = async (table: string, columns: string) => {
    const { data, count, error } = await admin.from(table).select(columns, { count: "exact" }).limit(summaryLimit);
    // A server-side row cap must not silently turn partial data into exact KPIs.
    if (error || !Array.isArray(data) || count !== data.length || data.length > summaryLimit) throw new IncompleteSummary();
    return data as Row[];
  };
  const [users, rosters, players, matches, participants, results, invitations] = await Promise.all([
    loadSummaryUsers(admin),
    rows("rosters", "id, created_at"),
    rows("players", "roster_id, archived_at, preferred_position, created_at"),
    rows("matches", "id, roster_id, team_size, status, rating_scale, created_at"),
    rows("match_participants", "performance_rating"),
    rows("match_results", "match_id, recorded_at"),
    rows("roster_invitations", "expires_at, accepted_at, created_at"),
  ]);
  return { users, rosters, players, matches, participants, results, invitations };
}

function dateFilter(value: unknown) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value ? value : null;
}

function period(body: Row) {
  const preset = body.preset === undefined ? "30d" : string(body.preset);
  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);
  const end = new Date(today); end.setUTCDate(end.getUTCDate() + 1);
  if (preset === "all") return { preset, from: null, to: null, label: "Histórico" };
  if (preset === "custom") {
    const from = dateFilter(body.from), to = dateFilter(body.to);
    return from && to && from < to ? { preset, from, to, label: "Rango personalizado" } : null;
  }
  const offset = preset === "today" ? 0 : preset === "7d" ? 6 : preset === "30d" ? 29 : preset === "90d" ? 89 : null;
  if (offset === null) return null;
  const start = new Date(today); start.setUTCDate(start.getUTCDate() - offset);
  return { preset, from: start.toISOString().slice(0, 10), to: end.toISOString().slice(0, 10), label: preset === "today" ? "Hoy" : `Últimos ${offset + 1} días` };
}

// This service is built from a single file. Mirror the application's positionLine
// mapping here while keeping the historical aggregate category keys stable.
const adminPositionGroups = ["goalkeeper", "defender", "midfielder", "forward"] as const;
type AdminPositionGroup = typeof adminPositionGroups[number];
const adminPositionGroup = new Map<unknown, AdminPositionGroup>([
  ["goalkeeper", "goalkeeper"], ["PO", "goalkeeper"],
  ["defender", "defender"], ["DFI", "defender"], ["DFC", "defender"], ["DFD", "defender"],
  ["midfielder", "midfielder"], ["MC", "midfielder"], ["MD", "midfielder"], ["MI", "midfielder"],
  ["forward", "forward"], ["DC", "forward"], ["EI", "forward"], ["ED", "forward"],
]);

function makeSummary(data: Awaited<ReturnType<typeof loadSummaryDataset>>, range: NonNullable<ReturnType<typeof period>>) {
  const now = Date.now();
  const resultMatchIds = new Set(data.results.map((result) => result.match_id));
  const filtered = (rows: Row[], field = "created_at") => rows.filter((row) => inRange(row[field], range.from, range.to));
  const userCreated = filtered(data.users), rostersCreated = filtered(data.rosters), playersCreated = filtered(data.players), matchesCreated = filtered(data.matches), invitationsCreated = filtered(data.invitations);
  const completedCreated = matchesCreated.filter((match) => match.status === "completed");
  const statusCounts = { accepted: 0, pending: 0, expired: 0 };
  for (const invite of invitationsCreated) statusCounts[statusForInvitation(invite, now)] += 1;
  const activePlayers = data.players.filter((player) => !player.archived_at);
  const playerCounts = new Map<unknown, number>();
  for (const player of activePlayers) playerCounts.set(player.roster_id, (playerCounts.get(player.roster_id) ?? 0) + 1);
  const rosterDistribution = Array<number>(7).fill(0);
  for (const roster of data.rosters) rosterDistribution[Math.min(6, playerCounts.get(roster.id) ?? 0)] += 1;
  const newDay = (date: string) => ({ date, users: 0, rosters: 0, players: 0, matches: 0, completed: 0, invitationsAccepted: 0 });
  type SeriesKey = Exclude<keyof ReturnType<typeof newDay>, "date">;
  const series = new Map<string, ReturnType<typeof newDay>>();
  const addSeries = (rows: Row[], field: string, key: SeriesKey) => {
    for (const row of rows) {
      const date = day(row[field]);
      const entry = series.get(date) ?? newDay(date);
      entry[key] += 1;
      series.set(date, entry);
    }
  };
  addSeries(userCreated, "created_at", "users");
  addSeries(rostersCreated, "created_at", "rosters");
  addSeries(playersCreated, "created_at", "players");
  addSeries(matchesCreated, "created_at", "matches");
  addSeries(filtered(data.results, "recorded_at"), "recorded_at", "completed");
  addSeries(filtered(data.invitations, "accepted_at"), "accepted_at", "invitationsAccepted");
  const positionCounts: Record<AdminPositionGroup, number> = { goalkeeper: 0, defender: 0, midfielder: 0, forward: 0 };
  let withoutPosition = 0;
  for (const player of activePlayers) {
    const group = adminPositionGroup.get(player.preferred_position);
    if (group === undefined) withoutPosition += 1;
    else positionCounts[group] += 1;
  }
  const performance = ["Muy mal", "Mal", "Normal", "Bien", "Muy bien"].map((label, index) => ({
    label, value: index - 2, count: data.participants.filter((row) => row.performance_rating === index - 2).length,
  }));
  const staleConfirmed = data.matches.filter((match) => match.status === "confirmed" && new Date(String(match.created_at)).getTime() < now - 7 * 86400000).length;
  const playerRosterIds = new Set(data.players.map((player) => player.roster_id));
  const matchRosterIds = new Set(data.matches.map((match) => match.roster_id));
  const resultRosterIds = new Set(data.matches.filter((match) => resultMatchIds.has(match.id)).map((match) => match.roster_id));
  return {
    range,
    kpis: {
      registeredUsers: data.users.length, registeredUsersInPeriod: userCreated.length, recentSignIns: data.users.filter((user) => inRange(user.last_sign_in_at, range.from, range.to)).length,
      rosters: data.rosters.length, rostersCreated: rostersCreated.length, activePlayers: activePlayers.length, archivedPlayers: data.players.length - activePlayers.length,
      playersPerRoster: data.rosters.length ? Number((activePlayers.length / data.rosters.length).toFixed(1)) : null, matchesCreated: matchesCreated.length,
      confirmedMatches: matchesCreated.filter((match) => match.status === "confirmed").length, completedMatches: completedCreated.length,
      completionRate: matchesCreated.length ? Number((completedCreated.length / matchesCreated.length * 100).toFixed(1)) : null,
      invitationsCreated: invitationsCreated.length, ...statusCounts,
      averageTeamSize: matchesCreated.length ? Number((matchesCreated.reduce((sum, match) => sum + number(match.team_size), 0) / matchesCreated.length).toFixed(1)) : null,
    },
    series: [...series.values()].sort((a, b) => a.date.localeCompare(b.date)),
    adoption: { registered: data.users.length, rosterActivity: data.rosters.length, rosterWithPlayer: playerRosterIds.size, rosterWithMatch: matchRosterIds.size, rosterWithResult: resultRosterIds.size },
    distributions: {
      playersPerRoster: rosterDistribution.map((count, min) => ({ label: min === 6 ? "6 o más" : String(min), count })),
      positions: adminPositionGroups.map((position) => ({ position, count: positionCounts[position] })), withoutPosition,
      ratingScale: [10, 100].map((scale) => ({ scale, count: data.matches.filter((match) => number(match.rating_scale) === scale).length })),
      performance,
      results: { withResult: resultMatchIds.size, withoutResult: data.matches.length - resultMatchIds.size, staleConfirmed },
    },
    definitions: [
      { kind: "exact", text: "Fechas en UTC. El tablero combina totales históricos con altas del período elegido. Los resultados diarios se agrupan por su fecha de registro." },
      { kind: "exact", text: "El estado de partidos e invitaciones es el actual. Los indicadores del período agrupan esos registros por su fecha de creación." },
      { kind: "exact", text: "Último acceso usa last_sign_in_at de Auth cuando está disponible; no equivale a uso activo diario." },
      { kind: "inferred", text: "La actividad se observa por plantel, sin atribuir partidos ni resultados a personas." },
      { kind: "unavailable", text: "No existen eventos para medir aperturas de la app, usuarios activos diarios ni sesiones de producto." },
    ],
  };
}

function userRows(data: Awaited<ReturnType<typeof loadDataset>>) {
  const resultsByMatch = new Set(data.results.map((result) => result.match_id));
  return data.users.map((user) => {
    const id = String(user.id), owned = data.rosters.filter((roster) => roster.owner_id === id), member = data.members.filter((entry) => entry.user_id === id);
    const participantRosterIds = unique([...owned.map((roster) => String(roster.id)), ...member.map((entry) => String(entry.roster_id))]);
    const matches = data.matches.filter((match) => participantRosterIds.includes(String(match.roster_id)));
    return { id, email: string(user.email), name: displayName(user), createdAt: string(user.created_at), lastSignInAt: string(user.last_sign_in_at), ownedRoster: owned[0] ? { id: owned[0].id, name: owned[0].name } : null, rosterCount: participantRosterIds.length, playersInOwnedRosters: data.players.filter((player) => owned.some((roster) => roster.id === player.roster_id)).length, matchesInRosters: matches.length, resultsInRosters: matches.filter((match) => resultsByMatch.has(match.id)).length, invitationsSent: data.invitations.filter((invite) => invite.created_by === id).length, invitationsAccepted: data.invitations.filter((invite) => invite.accepted_by === id).length };
  });
}

function rosterRows(data: Awaited<ReturnType<typeof loadDataset>>) {
  const users = new Map(data.users.map((user) => [String(user.id), user]));
  const resultsByMatch = new Set(data.results.map((result) => result.match_id));
  return data.rosters.map((roster) => {
    const players = data.players.filter((player) => player.roster_id === roster.id), matches = data.matches.filter((match) => match.roster_id === roster.id), completed = matches.filter((match) => match.status === "completed");
    return { id: String(roster.id), name: string(roster.name), owner: { id: roster.owner_id, email: string(users.get(String(roster.owner_id))?.email), name: displayName(users.get(String(roster.owner_id))) }, createdAt: string(roster.created_at), updatedAt: string(roster.updated_at), members: data.members.filter((member) => member.roster_id === roster.id).length, activePlayers: players.filter((player) => !player.archived_at).length, archivedPlayers: players.filter((player) => player.archived_at).length, matches: matches.length, completionRate: matches.length ? Number((completed.length / matches.length * 100).toFixed(1)) : null, lastMatchAt: matches.sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))[0]?.created_at ?? null, invitations: data.invitations.filter((invite) => invite.roster_id === roster.id).length, results: matches.filter((match) => resultsByMatch.has(match.id)).length };
  });
}

function matchRows(data: Awaited<ReturnType<typeof loadDataset>>) {
  const rosters = new Map(data.rosters.map((roster) => [String(roster.id), roster]));
  const results = new Map(data.results.map((result) => [String(result.match_id), result]));
  return data.matches.map((match) => ({ id: String(match.id), roster: { id: match.roster_id, name: rosters.get(String(match.roster_id))?.name ?? "Plantel eliminado" }, status: match.status, teamSize: number(match.team_size), ratingScale: number(match.rating_scale), createdAt: string(match.created_at), updatedAt: string(match.updated_at), participants: data.participants.filter((participant) => participant.match_id === match.id).length, result: results.get(String(match.id)) ? { outcome: results.get(String(match.id))?.outcome, goalDifference: results.get(String(match.id))?.goal_difference, recordedAt: results.get(String(match.id))?.recorded_at } : null }));
}

type Resource = "users" | "rosters" | "matches" | "invitations";
const directorySize = 8;
const maxDirectoryPage = 100;
const validId = (id: unknown): id is string => typeof id === "string" && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id);
const safeText = (value: unknown, limit = 160) => string(value)?.slice(0, limit) ?? null;
const safeNumber = (value: unknown) => typeof value === "number" && Number.isFinite(value) ? value : null;
const directoryError = (code: "invalid_request" | "not_found" | "unavailable", status: number) => json({ code }, status);

async function checkedRows(query: PromiseLike<{ data: unknown; error: unknown }>, max: number) {
  const { data, error } = await query;
  if (error || !Array.isArray(data) || data.length > max) throw new Error("directory query failed");
  return data as Row[];
}

async function dbPage(query: any, page: number, tieBreaker = "id") {
  const offset = (page - 1) * directorySize;
  const ordered = query.order(tieBreaker);
  const items = await checkedRows(ordered.range(offset, offset + directorySize), directorySize + 1);
  let hasMore = items.length > directorySize;
  if (items.length > 0 && items.length <= directorySize) {
    // Distinguish a final short page from a gateway cap below the lookahead size.
    const next = offset + items.length;
    hasMore = (await checkedRows(ordered.range(next, next), 1)).length > 0;
    if (hasMore && items.length < directorySize) throw new Error("directory page truncated by gateway");
  }
  return { items: items.slice(0, directorySize), hasMore };
}

async function accountById(admin: any, id: unknown): Promise<Row | null> {
  if (!validId(id)) return null;
  const { data, error } = await admin.auth.admin.getUserById(id);
  if (error?.status === 404) return null;
  if (error || !data?.user) throw new Error("directory identity unavailable");
  return data.user;
}

function accountLabel(user: Row | null) {
  return user === null ? null : safeText(displayName(user)) ?? safeText(user.email);
}

async function rowIndex(admin: any, table: string, columns: string, key: string, ids: unknown[]) {
  const uniqueIds = unique(ids.filter(validId));
  if (!uniqueIds.length) return new Map<string, Row>();
  const chunks = [];
  for (let index = 0; index < uniqueIds.length; index += directorySize) chunks.push(uniqueIds.slice(index, index + directorySize));
  const records = (await Promise.all(chunks.map((chunk) =>
    checkedRows(admin.from(table).select(columns).in(key, chunk).limit(chunk.length), chunk.length)
  ))).flat();
  return new Map(records.map((record) => [String(record[key]), record]));
}

async function accountIndex(admin: any, ids: unknown[]) {
  const uniqueIds = unique(ids.filter(validId));
  return new Map(await Promise.all(uniqueIds.map(async (id) => [id, accountLabel(await accountById(admin, id))] as const)));
}

async function directoryList(admin: any, resource: Resource, body: Row, page: number) {
  let status = body.status;
  if (status === "") status = undefined;
  if (resource === "users") {
    if (status !== undefined) return directoryError("invalid_request", 400);
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: directorySize });
    if (error || !Array.isArray(data?.users) || data.users.length > directorySize) throw new Error("directory users unavailable");
    const hasMore = data.total > page * directorySize || data.nextPage !== null && data.users.length === directorySize;
    const items = data.users.map((user: Row) => ({
      id: user.id, name: safeText(displayName(user)), email: safeText(user.email, 254),
      createdAt: string(user.created_at), lastSignInAt: string(user.last_sign_in_at),
    }));
    return json({ page, hasMore: page < maxDirectoryPage && hasMore, truncated: page === maxDirectoryPage && hasMore, items });
  }
  if (resource === "rosters") {
    if (status !== undefined) return directoryError("invalid_request", 400);
    const data = await dbPage(admin.from("rosters").select("id, name, owner_id, updated_at"), page);
    const owners = await accountIndex(admin, data.items.map((row) => row.owner_id));
    return directoryPage(page, data.hasMore, data.items.map((row) => ({
      id: row.id, name: safeText(row.name), owner: owners.get(String(row.owner_id)) ?? null, updatedAt: string(row.updated_at),
    })));
  }
  if (resource === "matches") {
    const from = body.from === undefined ? null : dateFilter(body.from);
    const to = body.to === undefined ? null : dateFilter(body.to);
    if ((body.from !== undefined && !from) || (body.to !== undefined && !to) || (from && to && from >= to)
      || (status !== undefined && status !== "confirmed" && status !== "completed")
      || (body.ratingScale !== undefined && body.ratingScale !== 10 && body.ratingScale !== 100)
      || (body.teamSize !== undefined && (!Number.isInteger(body.teamSize) || Number(body.teamSize) < 1 || Number(body.teamSize) > 100))) {
      return directoryError("invalid_request", 400);
    }
    let query = admin.from("matches").select("id, roster_id, team_size, status, rating_scale, created_at").order("created_at", { ascending: false });
    if (from) query = query.gte("created_at", from + "T00:00:00Z");
    if (to) query = query.lt("created_at", to + "T00:00:00Z");
    if (status) query = query.eq("status", status);
    if (body.ratingScale !== undefined) query = query.eq("rating_scale", body.ratingScale);
    if (body.teamSize !== undefined) query = query.eq("team_size", body.teamSize);
    const data = await dbPage(query, page);
    const [rosters, results] = await Promise.all([
      rowIndex(admin, "rosters", "id, name", "id", data.items.map((row) => row.roster_id)),
      rowIndex(admin, "match_results", "match_id, outcome, goal_difference", "match_id", data.items.map((row) => row.id)),
    ]);
    return directoryPage(page, data.hasMore, data.items.map((row) => ({
      id: row.id, roster: safeText(rosters.get(String(row.roster_id))?.name), status: string(row.status), teamSize: safeNumber(row.team_size),
      ratingScale: safeNumber(row.rating_scale), createdAt: string(row.created_at),
      outcome: string(results.get(String(row.id))?.outcome), margin: safeNumber(results.get(String(row.id))?.goal_difference),
    })));
  }
  if (status !== undefined && status !== "accepted" && status !== "pending" && status !== "expired") return directoryError("invalid_request", 400);
  const now = new Date();
  let query = admin.from("roster_invitations").select("id, roster_id, created_by, created_at, expires_at, accepted_at").order("created_at", { ascending: false });
  if (status === "accepted") query = query.not("accepted_at", "is", null);
  if (status === "pending") query = query.is("accepted_at", null).gt("expires_at", now.toISOString());
  if (status === "expired") query = query.is("accepted_at", null).lte("expires_at", now.toISOString());
  const data = await dbPage(query, page);
  const [rosters, creators] = await Promise.all([
    rowIndex(admin, "rosters", "id, name", "id", data.items.map((row) => row.roster_id)),
    accountIndex(admin, data.items.map((row) => row.created_by)),
  ]);
  return directoryPage(page, data.hasMore, data.items.map((row) => ({
    id: row.id, roster: safeText(rosters.get(String(row.roster_id))?.name), creator: creators.get(String(row.created_by)) ?? null,
    createdAt: string(row.created_at), expiresAt: string(row.expires_at), acceptedAt: string(row.accepted_at), status: statusForInvitation(row, now.getTime()),
  })));
}

function directoryPage(page: number, hasMore: boolean, items: Row[]) {
  return json({ page, hasMore: hasMore && page < maxDirectoryPage, truncated: hasMore && page === maxDirectoryPage, items });
}

type DetailItem = { label: string | null; date?: string | null; position?: string | null; outcome?: string | null; archived?: boolean; status?: string | null; ratingOffset?: number | null; performance?: number | null };
function details(page: number, title: string | null, groups: { kind: string; items: DetailItem[]; hasMore: boolean }[]) {
  const hasMore = groups.some((group) => group.hasMore);
  return json({ title, page, groups, hasMore: hasMore && page < maxDirectoryPage, truncated: hasMore && page === maxDirectoryPage });
}
async function directoryDetail(admin: any, resource: Resource, id: string, page: number) {
  if (resource === "invitations") return directoryError("invalid_request", 400);
  if (resource === "users") {
    const user = await accountById(admin, id);
    if (!user) return directoryError("not_found", 404);
    // The multiple-roster migration dropped the owner_id index. Do not scan
    // all rosters to infer an account's owned roster list.
    const member = await dbPage(admin.from("roster_access").select("roster_id").eq("user_id", id).eq("role", "technical"), page, "roster_id");
    const shared = await rowIndex(admin, "rosters", "id, name", "id", member.items.map((row) => row.roster_id));
    return details(page, accountLabel(user), [
      { kind: "technical", items: member.items.map((row) => ({ label: safeText(shared.get(String(row.roster_id))?.name) })), hasMore: member.hasMore },
    ]);
  }
  if (resource === "rosters") {
    const roster = (await checkedRows(admin.from("rosters").select("id, name, owner_id").eq("id", id).limit(1), 1))[0];
    if (!roster) return directoryError("not_found", 404);
    const [members, players, matches] = await Promise.all([
      dbPage(admin.from("roster_access").select("user_id").eq("roster_id", id).eq("role", "technical"), page, "user_id"),
      dbPage(admin.from("players").select("id, name, preferred_position, archived_at").eq("roster_id", id), page),
      dbPage(admin.from("matches").select("id, created_at, status").eq("roster_id", id).order("created_at", { ascending: false }), page),
    ]);
    const [accounts, results] = await Promise.all([
      accountIndex(admin, [...members.items.map((row) => row.user_id), ...(page === 1 ? [roster.owner_id] : [])]),
      rowIndex(admin, "match_results", "match_id, outcome", "match_id", matches.items.map((row) => row.id)),
    ]);
    return details(page, safeText(roster.name), [
      ...(page === 1 ? [{ kind: "owner", items: [{ label: accounts.get(String(roster.owner_id)) ?? null }], hasMore: false }] : []),
      { kind: "staff", items: members.items.map((row) => ({ label: accounts.get(String(row.user_id)) ?? null })), hasMore: members.hasMore },
      { kind: "players", items: players.items.map((row) => ({ label: safeText(row.name), archived: !!row.archived_at, position: string(row.preferred_position) })), hasMore: players.hasMore },
      { kind: "matches", items: matches.items.map((row) => ({ label: null, date: string(row.created_at), status: string(row.status), outcome: string(results.get(String(row.id))?.outcome) })), hasMore: matches.hasMore },
    ]);
  }
  const match = (await checkedRows(admin.from("matches").select("id, roster_id").eq("id", id).limit(1), 1))[0];
  if (!match) return directoryError("not_found", 404);
  const [one, two, rosters] = await Promise.all([
    dbPage(admin.from("match_participants").select("player_id, ordinal, rating_offset, performance_rating").eq("match_id", id).eq("team", 1), page, "ordinal"),
    dbPage(admin.from("match_participants").select("player_id, ordinal, rating_offset, performance_rating").eq("match_id", id).eq("team", 2), page, "ordinal"),
    rowIndex(admin, "rosters", "id, name", "id", [match.roster_id]),
  ]);
  const players = await rowIndex(admin, "players", "id, name, preferred_position", "id", unique([...one.items, ...two.items].map((row) => row.player_id)));
  const team = (kind: string, data: Awaited<ReturnType<typeof dbPage>>) => ({
    kind, hasMore: data.hasMore,
    items: data.items.map((row) => {
      const player = players.get(String(row.player_id));
      return { label: safeText(player?.name), position: string(player?.preferred_position), ratingOffset: safeNumber(row.rating_offset), performance: safeNumber(row.performance_rating) };
    }),
  });
  return details(page, safeText(rosters.get(String(match.roster_id))?.name), [team("teamOne", one), team("teamTwo", two)]);
}

async function runDirectory(admin: any, action: string, body: Row) {
  const { resource, id } = body;
  const page = body.page === undefined ? 1 : body.page;
  if ((resource !== "users" && resource !== "rosters" && resource !== "matches" && resource !== "invitations")
    || typeof page !== "number" || !Number.isInteger(page) || page < 1 || page > maxDirectoryPage) {
    return directoryError("invalid_request", 400);
  }
  try {
    if (action === "directory-detail") return validId(id) ? await directoryDetail(admin, resource, id, page) : directoryError("invalid_request", 400);
    return await directoryList(admin, resource, body, page);
  } catch {
    return directoryError("unavailable", 503);
  }
}

export async function handler(req: Request) {
    if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
    if (req.method !== "POST") return json({ message: "Método no permitido." }, 405);
    const authorization = req.headers.get("authorization") ?? "";
    if (!authorization.startsWith("Bearer ")) return json({ message: "Iniciá sesión para acceder a esta sección." }, 401);
    const url = Deno.env.get("SUPABASE_URL")!;
    const userClient = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: authorization } },
      db: { schema: "fulbo_parejo" }, auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: { user }, error } = await userClient.auth.getUser(authorization.slice(7));
    if (error || !user?.id) return json({ message: "Iniciá sesión para acceder a esta sección." }, 401);
    const ctx = { userClaims: { id: user.id }, supabaseAdmin: createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
      db: { schema: "fulbo_parejo" }, auth: { persistSession: false, autoRefreshToken: false },
    }) };
    const payload: unknown = await req.json().catch(() => null);
    const body = payload && typeof payload === "object" && !Array.isArray(payload) ? payload as Row : {};
    const action = string(body.action) as Action | null;
    if (!action) return json({ message: "Solicitud administrativa inválida." }, 400);
    const { data: adminRole, error: roleError } = await ctx.supabaseAdmin.from("admin_users").select("role").eq("user_id", ctx.userClaims.id).eq("role", "superadmin").maybeSingle();
    if (roleError) return json({ message: "No se pudo verificar el permiso." }, 500);
    if (!adminRole) return json({ message: "No tenés permiso para acceder a esta sección." }, 403);
    if (action === "access") return json({ isAdmin: true, role: "superadmin" });
    if (action === "directory" || action === "directory-detail") return runDirectory(ctx.supabaseAdmin, action, body);
    try {
      if (action === "summary") {
        const range = period(body);
        if (!range) return json({ message: "Período administrativo inválido." }, 400);
        return json(makeSummary(await loadSummaryDataset(ctx.supabaseAdmin), range));
      }
      const data = await loadDataset(ctx.supabaseAdmin);
      const page = Math.max(1, Math.floor(number(body.page) || 1)), pageSize = Math.min(50, Math.max(10, Math.floor(number(body.pageSize) || 20))), query = (string(body.query) ?? "").trim().toLowerCase();
      if (action === "users") {
        const rows = userRows(data).filter((row) => !query || [row.email, row.name].some((value) => value?.toLowerCase().includes(query))).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
        return json(pageOf(rows, page, pageSize));
      }
      if (action === "user-detail") {
        const row = userRows(data).find((user) => user.id === string(body.id));
        if (!row) return json({ message: "Usuario no encontrado." }, 404);
        const ids = new Set([...data.rosters.filter((roster) => roster.owner_id === row.id).map((roster) => roster.id), ...data.members.filter((member) => member.user_id === row.id).map((member) => member.roster_id)]);
        return json({ ...row, rosters: rosterRows(data).filter((roster) => ids.has(roster.id)) });
      }
      if (action === "rosters") return json(pageOf(rosterRows(data).filter((row) => !query || [row.name, row.owner.email, row.owner.name].some((value) => value?.toLowerCase().includes(query))).sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt))), page, pageSize));
      if (action === "roster-detail") {
        const roster = data.rosters.find((entry) => entry.id === string(body.id)); if (!roster) return json({ message: "Plantel no encontrado." }, 404);
        const users = new Map(data.users.map((user) => [String(user.id), user]));
        return json({ ...rosterRows(data).find((row) => row.id === roster.id), members: [roster.owner_id, ...data.members.filter((member) => member.roster_id === roster.id).map((member) => member.user_id)].map((id) => ({ id, email: string(users.get(String(id))?.email), name: displayName(users.get(String(id))) })), players: data.players.filter((player) => player.roster_id === roster.id).map((player) => ({ id: player.id, name: player.name, archived: Boolean(player.archived_at), position: player.preferred_position, icon: player.icon, color: player.color, baseRating: player.base_rating, learnedRating: player.learned_rating })), matches: matchRows(data).filter((match) => match.roster.id === roster.id).slice(0, 10) });
      }
      if (action === "matches") {
        const filters = (body.filters ?? {}) as Row; let rows = matchRows(data).filter((row) => inRange(row.createdAt, string(filters.from), string(filters.to)));
        if (filters.status) rows = rows.filter((row) => row.status === filters.status); if (filters.rosterId) rows = rows.filter((row) => row.roster.id === filters.rosterId); if (filters.ratingScale) rows = rows.filter((row) => row.ratingScale === number(filters.ratingScale)); if (filters.teamSize) rows = rows.filter((row) => row.teamSize === number(filters.teamSize));
        return json(pageOf(rows.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))), page, pageSize));
      }
      if (action === "match-detail") {
        const match = matchRows(data).find((entry) => entry.id === string(body.id)); if (!match) return json({ message: "Partido no encontrado." }, 404);
        const players = new Map(data.players.map((player) => [String(player.id), player]));
        return json({ ...match, teams: [1, 2].map((team) => data.participants.filter((participant) => participant.match_id === match.id && number(participant.team) === team).sort((a, b) => number(a.ordinal) - number(b.ordinal)).map((participant) => ({ player: { id: participant.player_id, name: players.get(String(participant.player_id))?.name ?? "Jugador eliminado", position: players.get(String(participant.player_id))?.preferred_position ?? null }, ratingOffset: participant.rating_offset, performanceRating: participant.performance_rating }))) });
      }
      if (action === "invitations") {
        const invitationFilters = (body.filters ?? {}) as Row;
        const rows = data.invitations.map((invite) => ({ id: invite.id, roster: string(data.rosters.find((roster) => roster.id === invite.roster_id)?.name) ?? "Plantel eliminado", createdAt: invite.created_at, expiresAt: invite.expires_at, acceptedAt: invite.accepted_at, status: statusForInvitation(invite, Date.now()), creator: { id: invite.created_by, email: string(data.users.find((user) => user.id === invite.created_by)?.email), name: displayName(data.users.find((user) => user.id === invite.created_by)) } })).filter((row) => (!query || [row.roster, row.creator.email, row.creator.name].some((value) => value?.toLowerCase().includes(query))) && (!invitationFilters.status || row.status === invitationFilters.status)).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
        return json(pageOf(rows, page, pageSize));
      }
      return json({ message: "Consulta administrativa desconocida." }, 400);
    } catch (exception) {
      if (exception instanceof IncompleteSummary) return json({ message: "Resumen administrativo no disponible." }, 503);
      return json({ message: "No se pudieron cargar los datos administrativos. Intentá de nuevo." }, 500);
    }
}

if (import.meta.main) Deno.serve({ hostname: "::", port: Number(Deno.env.get("PORT") ?? "8000") }, handler);
