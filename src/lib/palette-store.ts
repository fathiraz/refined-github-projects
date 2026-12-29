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
    if (next !== null && sprintOpen) {
      sprintOpen = false
      for (const fn of sprintListeners) fn()
    }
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

/** Whether the header Sprint panel overlay is open, paired with its anchor button ref
 *  (kept after close so Primer's Overlay returns focus to the button). */
let sprintOpen = false
const sprintAnchorRef: { current: HTMLElement | null } = { current: null }
const sprintListeners = new Set<() => void>()

export const sprintOverlay = {
  ref: sprintAnchorRef,
  anchor: (): HTMLElement | null => sprintAnchorRef.current,
  snapshot: (): boolean => sprintOpen,
  subscribe(fn: () => void): () => void {
    sprintListeners.add(fn)
    return () => sprintListeners.delete(fn)
  },
  set(open: boolean, anchor?: HTMLElement | null): void {
    if (open && current !== null) {
      current = null
      for (const fn of listeners) fn()
    }
    if (anchor !== undefined) sprintAnchorRef.current = anchor
    if (sprintOpen === open) return
    sprintOpen = open
    for (const fn of sprintListeners) fn()
  },
  toggle(anchor: HTMLElement): void {
    sprintOverlay.set(!sprintOpen, anchor)
  },
}

export function useSprintOpen(): boolean {
  return useSyncExternalStore(
    sprintOverlay.subscribe,
    sprintOverlay.snapshot,
    sprintOverlay.snapshot,
  )
}
