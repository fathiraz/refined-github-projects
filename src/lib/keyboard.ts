import type { Step } from '@/lib/command-bar'
import { backFrom, palette } from '@/lib/palette-store'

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

export function chordFor(
  e: KeyboardEventLike,
  count: number,
  singleKeyEnabled = true,
): Step | null {
  const key = e.key.toLowerCase()
  const mod = e.metaKey || e.ctrlKey

  if (mod) {
    if (key === 'k' && !e.shiftKey) return COMBO.k
    if (!e.shiftKey) return null
    if ((key === 'backspace' || key === 'v') && e.inInput) return null
    const step = COMBO[key]
    return step && count > 0 && (key !== 'd' || count === 1) ? step : null
  }

  if (!singleKeyEnabled || e.inInput || e.shiftKey || e.altKey) return null
  if (count === 0) return null
  const step = BARE[key]
  if (!step) return null
  if (key === 'd' && count > 1) return { kind: 'delete' }
  return step
}

export function isMacPlatform(
  nav:
    | { userAgentData?: { platform?: string }; platform?: string; userAgent?: string }
    | undefined = typeof navigator === 'undefined' ? undefined : navigator,
): boolean {
  const p = nav?.userAgentData?.platform ?? nav?.platform ?? nav?.userAgent ?? ''
  return /mac/i.test(p)
}

const IS_MAC = isMacPlatform()

/** Formats a canonical Mac chord hint (`⌘⇧V`) for the current platform. */
export function formatCombo(combo: string, mac = IS_MAC): string {
  if (mac) return combo
  return combo.replaceAll('⌘', 'Ctrl+').replaceAll('⇧', 'Shift+').replaceAll('⌫', 'Backspace')
}

/** Our palette and the portal its overlays render in. */
const OURS = '.rgp-palette, .rgp-portal-root'

/** Never hijack a real text field — inside one, ⌘A is GitHub's (and the
 *  browser's) select-all, and stealing it is a worse bug than the missing
 *  feature it replaces. Selects and ARIA text widgets count too. */
export function isTypingTarget(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false
  return (
    el.isContentEditable ||
    ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName) ||
    el.closest('[role~="textbox"], [role~="combobox"], [role~="searchbox"]') !== null
  )
}

export function installShortcuts(h: { selectAll(): void; clear(): void }): () => void {
  const onKeyDown = (e: KeyboardEvent) => {
    if (isTypingTarget(e.target)) return
    if (e.key === 'Escape') {
      // Aimed inside our palette or an overlay of ours (one a control there prevented): theirs.
      if ((e.target as Element).closest?.(OURS)) return
      // Another dialog owns Escape while it's open — Primer closes it itself, and
      // clearing the selection here would strand the dialog with no item to
      // show (DuplicateDialog's `!item` branch never resolves).
      const dialogs = [...document.querySelectorAll('[role="dialog"]')]
      if (dialogs.some((d) => !d.closest(OURS))) return
      // Palette open, focus elsewhere (⌘K): one step a press. Deep duplicate's dialog: no move.
      const step = palette.snapshot()
      if (step && step.kind !== 'duplicate') {
        e.preventDefault()
        palette.set(backFrom(step))
        return
      }
      if (!step) h.clear()
    } else if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === 'a') {
      // ⌘⇧A is random assign's chord (chords.ts).
      e.preventDefault()
      h.selectAll()
    }
  }
  document.addEventListener('keydown', onKeyDown)
  return () => document.removeEventListener('keydown', onKeyDown)
}
