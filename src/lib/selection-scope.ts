/** `escalate` is the id set to select, not a sentence — the count and the
 *  copy belong in the JSX, which already renders `{selected.size} selected`. */
export interface ScopeSummary {
  scope: string | null
  escalate: string[] | null
}

export function scopeSummary(input: {
  selected: ReadonlySet<string>
  groups: readonly { label: string | null; ids: string[] }[]
  loadedIds: readonly string[]
  projectIds: readonly string[]
}): ScopeSummary {
  const { selected, groups, loadedIds, projectIds } = input

  const hit = groups.filter((g) => g.ids.some((id) => selected.has(id)))
  const scope =
    hit.length === 0 ? null : hit.length === 1 ? `in ${hit[0].label}` : `across ${hit.length} groups`

  const escalate =
    loadedIds.length > 0 &&
    loadedIds.every((id) => selected.has(id)) &&
    projectIds.length > selected.size
      ? [...projectIds]
      : null

  return { scope, escalate }
}
