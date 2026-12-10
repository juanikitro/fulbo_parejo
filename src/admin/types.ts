export type PeriodPreset = 'today' | '7d' | '30d' | '90d' | 'all' | 'custom'
export interface AdminAccess { isAdmin: boolean; role?: string }
export interface AdminFilter { preset: PeriodPreset; from?: string; to?: string }

export interface AdminSummary {
  range: { preset: PeriodPreset; from: string | null; to: string | null; label: string }
  kpis: Record<'registeredUsers' | 'registeredUsersInPeriod' | 'recentSignIns' | 'rosters' | 'rostersCreated' | 'activePlayers' | 'archivedPlayers' | 'playersPerRoster' | 'matchesCreated' | 'confirmedMatches' | 'completedMatches' | 'completionRate' | 'invitationsCreated' | 'accepted' | 'pending' | 'expired' | 'averageTeamSize', number | null>
  series: Array<{ date: string; users: number; rosters: number; players: number; matches: number; completed: number; invitationsAccepted: number }>
  adoption: { registered: number; rosterActivity: number; rosterWithPlayer: number; rosterWithMatch: number; rosterWithResult: number }
  distributions: { playersPerRoster: Array<{ label: string; count: number }>; positions: Array<{ position: string; count: number }>; withoutPosition: number; ratingScale: Array<{ scale: number; count: number }>; performance: Array<{ label: string; value: number; count: number }>; results: { withResult: number; withoutResult: number; staleConfirmed: number } }
  definitions: Array<{ kind: 'exact' | 'inferred' | 'unavailable'; text: string }>
}

export type AdminResource = 'users' | 'rosters' | 'matches' | 'invitations'
export type AdminDirectoryOptions = { resource: AdminResource; page: number; status?: string; from?: string; to?: string; ratingScale?: number; teamSize?: number }
export type AdminDetailOptions = { resource: Exclude<AdminResource, 'invitations'>; id: string; page: number }

type AccountRow = { id: string; name: string | null; email: string | null; createdAt: string | null; lastSignInAt: string | null }
type RosterRow = { id: string; name: string | null; owner: string | null; updatedAt: string | null }
type MatchRow = { id: string; roster: string | null; createdAt: string | null; status: string | null; teamSize: number | null; ratingScale: number | null; outcome: string | null; margin: number | null }
type InvitationRow = { id: string; roster: string | null; creator: string | null; createdAt: string | null; expiresAt: string | null; acceptedAt: string | null; status: string | null }

export type AdminDirectoryRow = AccountRow | RosterRow | MatchRow | InvitationRow
export type AdminPageInfo = { page: number; hasMore: boolean; truncated: boolean }
export type AdminDirectoryPage = AdminPageInfo & { items: AdminDirectoryRow[] }
export type AdminDetailRow = { label: string | null; date?: string | null; position?: string | null; outcome?: string | null; archived?: boolean; status?: string | null; ratingOffset?: number | null; performance?: number | null }
export type AdminDetailPage = AdminPageInfo & {
  title: string | null
  groups: Array<{ kind: string; items: AdminDetailRow[]; hasMore: boolean }>
}
