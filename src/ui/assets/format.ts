import { TPS } from '../../../shared/time'

/** "MM:SS" (or "H:MM:SS") for card badges. Local so the panel does not depend on optional helpers. */
export function formatDuration(ticks: number): string {
  const total = Math.max(0, Math.round(ticks / TPS))
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  const mm = String(m).padStart(2, '0')
  const ss = String(s).padStart(2, '0')
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`
}

/** Case-insensitive match of every whitespace-separated term against any of the haystacks. */
export function matchesQuery(query: string, ...haystacks: (string | undefined)[]): boolean {
  const q = query.trim().toLowerCase()
  if (!q) return true
  const hay = haystacks.filter(Boolean).join(' ').toLowerCase()
  return q.split(/\s+/).every((term) => hay.includes(term))
}
