export function parseInitialRating(draft: string): number | null {
  if (!draft.trim()) return null
  const rating = Number(draft)
  return Number.isFinite(rating) && rating >= 0 && rating <= 100 ? rating : null
}

// Send intent rather than the editor's stale copy of the base.
export const requestedBaseRating = (rating: number, startingBase: number): number | null =>
  rating === startingBase ? null : rating
