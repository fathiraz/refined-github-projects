import type { ProjectItem } from '@/lib/github'
import { itemKey } from '@/lib/project-table-dom'

export type MoveAction = 'top' | 'bottom' | 'before' | 'after'

/** One position mutation. `afterId: null` means "first in the list", which is
 *  how GitHub spells Top of board. */
export interface ReorderOp {
  itemId: string
  afterId: string | null
}

/** Build the target order, then emit one op per moved item naming its explicit
 *  predecessor. Chaining matters: the queue runs these one second apart, so
 *  each op has to be correct against the order the previous one left behind.
 *  `selected` holds `itemKey`s — what the selection store keys on. */
export function reorderOps(
  items: readonly ProjectItem[],
  selected: ReadonlySet<string>,
  action: MoveAction,
  targetItemId: string | null = null,
): ReorderOp[] {
  const picked = items.filter((i) => selected.has(itemKey(i)))
  if (picked.length === 0) return []
  const rest = items.filter((i) => !selected.has(itemKey(i)))

  let order: ProjectItem[]
  if (action === 'top') {
    order = [...picked, ...rest]
  } else if (action === 'bottom') {
    order = [...rest, ...picked]
  } else {
    // Targets exclude the selection, so an index here is always into `rest`.
    const at = rest.findIndex((i) => i.itemId === targetItemId)
    if (at === -1) return []
    const cut = action === 'before' ? at : at + 1
    order = [...rest.slice(0, cut), ...picked, ...rest.slice(cut)]
  }

  return order.flatMap((item, i) =>
    selected.has(itemKey(item))
      ? [{ itemId: item.itemId, afterId: order[i - 1]?.itemId ?? null }]
      : [],
  )
}
