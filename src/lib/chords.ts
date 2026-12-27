import type { Step } from '@/lib/command-bar'

/** Only the modifier fields and key of a `KeyboardEvent` a chord depends on, plus whether
 *  focus is in a text field — so this stays a pure function with a unit test. */
export interface KeyboardEventLike {
  key: string
  metaKey: boolean
  ctrlKey: boolean
  shiftKey: boolean
  altKey: boolean
  inInput: boolean
}

/** Bare letters, per mockup 2e/2f/2g. `d` is Deep duplicate at a selection of
 *  one and Delete above it; `chordFor` makes that split. `Delete` is the
 *  confirm step's own key and works at any count. */
const BARE: Record<string, Step> = {
  r: { kind: 'rename' },
  o: { kind: 'reorder' },
  a: { kind: 'assign' },
  d: { kind: 'duplicate' },
  c: { kind: 'mark' },
  p: { kind: 'mark' },
  l: { kind: 'lock' },
  e: { kind: 'root' },
  m: { kind: 'mark' },
  t: { kind: 'transfer' },
  delete: { kind: 'delete' },
}

/** Combos, which fire even from inside the bar's own input. */
const COMBO: Record<string, Step> = {
  k: { kind: 'root' },
  e: { kind: 'root' },
  b: { kind: 'root' },
  x: { kind: 'mark' },
  o: { kind: 'mark' },
  f: { kind: 'mark' },
  l: { kind: 'lock' },
  d: { kind: 'duplicate' },
  r: { kind: 'rename' },
  j: { kind: 'reorder' },
  a: { kind: 'assign' },
  m: { kind: 'transfer' },
  backspace: { kind: 'delete' },
  v: { kind: 'export' },
}

export function chordFor(e: KeyboardEventLike, count: number): Step | null {
  const key = e.key.toLowerCase()
  const mod = e.metaKey || e.ctrlKey

  if (mod) {
    // ⌘K is the palette and needs no selection; ⌘⇧E/R/J/A/M/V/⌫/B/X/O/F/L/D all act on one.
    if (key === 'k' && !e.shiftKey) return COMBO.k
    if (!e.shiftKey) return null
    // ⌘⇧⌫ is also "delete to the start of the line" in a text field, and ⌘⇧V
    // is "paste and match style".
    if ((key === 'backspace' || key === 'v') && e.inInput) return null
    const step = COMBO[key]
    // ⌘⇧D is Deep duplicate, which takes exactly one item.
    return step && count > 0 && (key !== 'd' || count === 1) ? step : null
  }

  // Main's plain shortcuts ignored Shift and Alt.
  if (e.inInput || e.shiftKey || e.altKey) return null
  if (count === 0) return null
  const step = BARE[key]
  if (!step) return null
  if (key === 'd' && count > 1) return { kind: 'delete' }
  return step
}
