import type { Chip } from '@/lib/command-bar'
import { chipValue } from '@/lib/field-kinds'
import { UPDATE_ITEM_FIELD } from '@/lib/github'
import type { WriteTask } from '@/lib/write-queue'

interface ProjectItemNode {
  id: string
  project: { id: string }
}

/** `ISSUE_PROJECT_ITEM` returns every project the issue belongs to; only the
 *  one we're editing has an item id worth writing to. Empty string means "not
 *  in this project" — the caller turns that into a queue failure rather than a
 *  write against the wrong board. */
export function pickItemId(data: unknown, projectId: string): string {
  const nodes =
    (data as { repository?: { issue?: { projectItems?: { nodes?: ProjectItemNode[] } } } })
      ?.repository?.issue?.projectItems?.nodes ?? []
  return nodes.find((n) => n.project.id === projectId)?.id ?? ''
}

/** One `UPDATE_ITEM_FIELD` per staged chip. No thunks: the item id is already
 *  resolved before any of this is enqueued, so every task's variables are
 *  plain data and a failure fails exactly one field. */
export function projectFieldTasks(
  itemId: string,
  projectId: string,
  chips: readonly Chip[],
  label: string,
): WriteTask[] {
  return chips.map((c) => ({
    query: UPDATE_ITEM_FIELD,
    variables: { project: projectId, item: itemId, field: c.fieldId, value: chipValue(c) },
    label,
  }))
}
