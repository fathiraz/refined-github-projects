/** What a confirm step froze when it opened, as far as staleness is concerned.
 *  Delete and transfer both keep a snapshot of the selection they reviewed. */
export interface Reviewed {
  projectId: string | undefined
  /** Every selected key at open, resolved or not. */
  keys: string[]
}

export interface Current {
  projectId: string | undefined
  selected: ReadonlySet<string>
}

/** True once the selection or the project is no longer what the step reviewed.
 *  Comparing the keys, not just how many, catches one item swapped for another. */
export function snapshotStale(snapshot: Reviewed, now: Current): boolean {
  return (
    snapshot.projectId !== now.projectId ||
    snapshot.keys.length !== now.selected.size ||
    snapshot.keys.some((key) => !now.selected.has(key))
  )
}
