import { plural } from '@/lib/command-bar'
import {
  CLOSE_ISSUE, LOCK_ISSUE, PIN_ISSUE, REOPEN_ISSUE, UNLOCK_ISSUE, UNPIN_ISSUE,
} from '@/lib/github'

export type MarkVerb = 'close' | 'notPlanned' | 'reopen' | 'pin' | 'unpin' | 'lock' | 'unlock'

export interface MarkRow {
  verb: MarkVerb
  label: string
  section: 'Status' | 'Visibility' | 'Conversation'
  /** Mockup 2g's per-row chord hint — the same letter `chords.ts`'s bare `C` /
   *  `P` / `L` opens this step on. */
  kbd: 'C' | 'P' | 'L'
}

const QUERIES: Record<MarkVerb, string> = {
  close: CLOSE_ISSUE,
  notPlanned: CLOSE_ISSUE,
  reopen: REOPEN_ISSUE,
  pin: PIN_ISSUE,
  unpin: UNPIN_ISSUE,
  lock: LOCK_ISSUE,
  unlock: UNLOCK_ISSUE,
}

export function verbQuery(verb: MarkVerb): string {
  return QUERIES[verb]
}

/** GitHub's four accepted `LockReason` values with the mockup's own wording —
 *  "Too heated", not the `TOO_HEATED` a string transform would produce. */
export const LOCK_REASONS = [
  { value: 'OFF_TOPIC', label: 'Off-topic' },
  { value: 'TOO_HEATED', label: 'Too heated' },
  { value: 'RESOLVED', label: 'Resolved' },
  { value: 'SPAM', label: 'Spam' },
] as const
export type LockReason = (typeof LOCK_REASONS)[number]['value']

/** Status counts come from the rows themselves, so the label is the
 *  confirmation — this is the only flow with no Apply. One unseen item and both
 *  rows go uncounted rather than under-report. Pin and lock are never legible
 *  from the DOM, so both directions always render. */
export function markRows(state: { open: number; closed: number; unknown: number }): MarkRow[] {
  const rows: MarkRow[] = []

  if (state.unknown > 0) {
    rows.push({ verb: 'close', label: 'Close issues', section: 'Status', kbd: 'C' })
    rows.push({ verb: 'notPlanned', label: 'Close issues as not planned', section: 'Status', kbd: 'C' })
    rows.push({ verb: 'reopen', label: 'Reopen issues', section: 'Status', kbd: 'C' })
  } else {
    if (state.open > 0) {
      const open = plural(state.open, 'open issue')
      rows.push({ verb: 'close', label: `Close ${open}`, section: 'Status', kbd: 'C' })
      rows.push({
        verb: 'notPlanned',
        label: `Close ${open} as not planned`,
        section: 'Status',
        kbd: 'C',
      })
    }
    if (state.closed > 0)
      rows.push({
        verb: 'reopen',
        label: `Reopen ${plural(state.closed, 'closed issue')}`,
        section: 'Status',
        kbd: 'C',
      })
  }

  rows.push(
    { verb: 'pin', label: 'Pin issues', section: 'Visibility', kbd: 'P' },
    { verb: 'unpin', label: 'Unpin issues', section: 'Visibility', kbd: 'P' },
    { verb: 'lock', label: 'Lock conversations', section: 'Conversation', kbd: 'L' },
    { verb: 'unlock', label: 'Unlock conversations', section: 'Conversation', kbd: 'L' },
  )
  return rows
}
