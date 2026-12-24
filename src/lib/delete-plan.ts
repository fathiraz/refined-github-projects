import { DELETE_ITEM, type ProjectItem } from '@/lib/github'
import { itemKey } from '@/lib/project-table-dom'
import type { QueueRun, WriteTask } from '@/lib/write-queue'

/** The card reads "Bulk delete · N items" and "Removing …". */
export const DELETE_RUN: QueueRun = { title: 'Bulk delete', verb: 'Removing' }

/** From this many items on, the user types the word before Delete unlocks. */
export const TYPED_CONFIRM_FROM = 10
export const CONFIRM_WORD = 'delete'
/** Titles shown before "Show N more". */
export const PREVIEW_COUNT = 5

/** One write per item. It sends the project item id: `contentId` is the issue's
 *  own node id, and `deleteProjectV2Item` has no use for it. */
export function planDelete(items: readonly ProjectItem[], projectId: string): WriteTask[] {
  return items.map((item) => ({
    query: DELETE_ITEM,
    variables: { project: projectId, item: item.itemId },
    label: item.title,
  }))
}

export function deleteConfirmed(count: number, typed: string): boolean {
  return count > 0 && (count < TYPED_CONFIRM_FROM || typed === CONFIRM_WORD)
}

/** What the confirm step showed the user, frozen when it opened. Confirm sends
 *  `tasks` and nothing else, so the writes are the ones that were reviewed. */
export interface DeleteSnapshot {
  projectId: string | undefined
  /** Every selected key at open, resolved or not. */
  keys: string[]
  tasks: WriteTask[]
  pullRequests: number
  /** Selected keys with no loaded item. They are never deleted. */
  unresolved: number
}

interface Current {
  projectId: string | undefined
  selected: ReadonlySet<string>
}

export function snapshotDelete(input: Current & { items: readonly ProjectItem[] }): DeleteSnapshot {
  // Board order, not selection order, so the card runs top to bottom.
  const picked = input.items.filter((i) => input.selected.has(itemKey(i)))
  return {
    projectId: input.projectId,
    keys: [...input.selected],
    tasks: input.projectId ? planDelete(picked, input.projectId) : [],
    pullRequests: picked.filter((i) => i.typename === 'PullRequest').length,
    unresolved: input.selected.size - picked.length,
  }
}

/** True once the selection or the project is no longer what the step reviewed.
 *  Comparing the keys, not just how many, catches one item swapped for another. */
export function snapshotStale(snapshot: DeleteSnapshot, now: Current): boolean {
  return (
    snapshot.projectId !== now.projectId ||
    snapshot.keys.length !== now.selected.size ||
    snapshot.keys.some((key) => !now.selected.has(key))
  )
}
