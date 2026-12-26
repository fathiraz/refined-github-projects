import { useSyncExternalStore } from 'react'
import type { Step } from '@/lib/command-bar'

/** The palette's open step, `null` while it is closed. It lives here, not in `SelectionBar`'s
 *  state, so the bar and the Sprint button in GitHub's header open and close the same palette. */
let current: Step | null = null
const listeners = new Set<() => void>()

export const palette = {
  snapshot: (): Step | null => current,
  subscribe(fn: () => void): () => void {
    listeners.add(fn)
    return () => listeners.delete(fn)
  },
  set(next: Step | null): void {
    if (Object.is(current, next)) return
    current = next
    for (const fn of listeners) fn()
  },
  /** Closes the palette when it is on `step`'s kind already, else opens `step`. */
  toggle(step: Step): void {
    palette.set(current?.kind === step.kind ? null : step)
  },
}

/** Esc's one move for an open palette, wherever focus is: a step goes back to the field list,
 *  the list closes. */
export function backFrom(step: Step): Step | null {
  return step.kind === 'root' ? null : { kind: 'root' }
}

export function usePaletteStep(): Step | null {
  return useSyncExternalStore(palette.subscribe, palette.snapshot, palette.snapshot)
}
