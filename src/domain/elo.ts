export type RecordedResult = 'teamOne' | 'teamTwo' | 'draw'
export type PerformanceRating = -2 | -1 | 0 | 1 | 2
// Every rating lives on one 1-100 scale (the legacy 10-point scale was migrated by
// 20261211220000_hundred_point_rating_scale.sql).
export const RATING_SCALE = 100
export const RATING_MIN = 1

export const performanceLevels: { value: PerformanceRating; label: string }[] = [
  { value: -2, label: 'Muy mal' },
  { value: -1, label: 'Mal' },
  { value: 0, label: 'Normal' },
  { value: 1, label: 'Bien' },
  { value: 2, label: 'Muy bien' },
]
