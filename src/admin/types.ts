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
