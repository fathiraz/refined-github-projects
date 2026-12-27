import type { ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'

/** GitHub's own React numbers its ids like ours (`_r_9_`) in the same document,
 *  so without a prefix a label's `for` can point at GitHub's element instead. */
export const ROOT_OPTIONS = { identifierPrefix: 'rgp-' }

const roots = new Map<HTMLElement, Root>()

function drop(slot: HTMLElement): void {
  roots.get(slot)?.unmount()
  roots.delete(slot)
  slot.remove()
}

/** GitHub's own React can wipe a slot out of its cell without telling us. Its
 *  root would stay subscribed to the selection store, so unmount those. `all`
 *  drops every slot, for a page that is no longer a project. */
export function sweepSlots(all = false): void {
  for (const slot of roots.keys()) if (all || !slot.isConnected) drop(slot)
}

/**
 * Keeps one slot in `host`, tied to `key` through `data-rgp-key`. GitHub reuses
 * row elements for other issues as the list scrolls, so presence alone is not
 * enough: the same key keeps the slot, a different key replaces it, and a null
 * key (the row is no longer an issue row) removes it. `insert` decides where in
 * `host` a new slot lands. `refresh` re-renders an existing slot, for boxes that
 * read the live DOM and must repaint when more rows load.
 */
export function syncSlot(
  host: Element,
  key: string | null,
  render: () => ReactNode,
  insert: (slot: HTMLElement) => void,
  refresh = false,
): void {
  const slot = host.querySelector<HTMLElement>(':scope > .rgp-slot')
  if (slot && slot.dataset.rgpKey === key) {
    if (refresh) roots.get(slot)?.render(render())
    return
  }
  if (slot) drop(slot)
  if (key === null) return

  const next = document.createElement('span')
  next.className = 'rgp-slot'
  next.dataset.rgpKey = key
  next.setAttribute('draggable', 'false')
  next.addEventListener('pointerdown', (e) => e.stopPropagation())
  insert(next)
  const root = createRoot(next, ROOT_OPTIONS)
  roots.set(next, root)
  root.render(render())
}
