const UNITS: readonly [string, number][] = [
  ['d', 86_400_000],
  ['h', 3_600_000],
  ['m', 60_000],
]

/** Anything inside the last minute reads as "just now" — a token checked 12
 *  seconds ago and one checked 48 seconds ago are the same fact to a reader.
 *  Hand-rolled to match the design copy ("checked 2m ago") exactly — the
 *  `Intl.RelativeTimeFormat` equivalent renders "2 min. ago". */
export function relativeTime(then: number, now: number = Date.now()): string {
  const elapsed = now - then
  // Negated rather than `elapsed < 60_000` so a NaN elapsed — a token record
  // stored by an older build, before `checkedAt` existed — takes this branch
  // instead of falling through to a `find` that matches nothing.
  if (!(elapsed >= 60_000)) return 'just now'
  // Past the 60s cutoff the 'm' entry always matches, so the loop always
  // returns — no fallback needed after it.
  const [unit, ms] = UNITS.find(([, ms]) => elapsed >= ms)!
  return `${Math.floor(elapsed / ms)}${unit} ago`
}
