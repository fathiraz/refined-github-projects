const UNITS: readonly [Intl.RelativeTimeFormatUnit, number][] = [
  ['day', 86_400_000],
  ['hour', 3_600_000],
  ['minute', 60_000],
]

const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto', style: 'short' })

/** Anything inside the last minute reads as "just now" — a token checked 12
 *  seconds ago and one checked 48 seconds ago are the same fact to a reader. */
export function relativeTime(then: number, now: number = Date.now()): string {
  const elapsed = now - then
  if (elapsed < 60_000) return 'just now'
  // Past the 60s cutoff the 'minute' entry always matches, so the loop always
  // returns — no fallback needed after it.
  const [unit, ms] = UNITS.find(([, ms]) => elapsed >= ms)!
  return rtf.format(-Math.floor(elapsed / ms), unit)
}
