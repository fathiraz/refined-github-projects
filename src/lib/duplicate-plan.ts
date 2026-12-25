import { chipValue } from '@/lib/field-kinds'
import {
  ADD_BLOCKED_BY,
  ADD_SUB_ISSUE,
  ADD_TO_PROJECT,
  CREATE_ISSUE,
  UPDATE_ISSUE_TYPE,
  UPDATE_ITEM_FIELD,
} from '@/lib/github'
import type { ItemDetails } from '@/lib/item-details'
import type { WriteTask } from '@/lib/write-queue'

export interface DuplicateChoices {
  title: string
  body: boolean
  assignees: boolean
  labels: boolean
  issueType: boolean
  fields: boolean
  parent: boolean
  blockedBy: boolean
  blocking: boolean
}

/** Everything carries over by default except the relationships — a copy that
 *  silently joins the original's parent or blocks the same issues surprises
 *  people. Parent, Blocked by and Blocking are opt-in. */
export function defaultChoices(d: ItemDetails): DuplicateChoices {
  return {
    title: `${d.title} (copy)`,
    body: true,
    assignees: true,
    labels: true,
    issueType: true,
    fields: true,
    parent: false,
    blockedBy: false,
    blocking: false,
  }
}

/**
 * One duplicate is a chain: create the issue, attach it to the project, then
 * write everything that needs the new ids. The two ids arrive through
 * `onData`, and every later task reads them from a thunk — safe because the
 * queue is FIFO at `concurrency: 1`.
 */
export function duplicateTasks(
  d: ItemDetails,
  c: DuplicateChoices,
  projectId: string,
): WriteTask[] {
  let issueId = ''
  let itemId = ''
  const label = c.title

  const tasks: WriteTask[] = [
    {
      query: CREATE_ISSUE,
      variables: {
        repo: d.repoId,
        title: c.title,
        body: c.body ? d.body : undefined,
        assignees: c.assignees ? d.assignees.map((a) => a.id) : undefined,
        labels: c.labels ? d.labels.map((l) => l.id) : undefined,
      },
      label,
      onData: (data) => {
        issueId = (data as { createIssue: { issue: { id: string } } }).createIssue.issue.id
      },
    },
    {
      query: ADD_TO_PROJECT,
      variables: () => ({ project: projectId, content: issueId }),
      label,
      onData: (data) => {
        itemId = (data as { addProjectV2ItemById: { item: { id: string } } }).addProjectV2ItemById
          .item.id
      },
    },
  ]

  // Labels and assignees ride on createIssue; issue type cannot.
  if (c.issueType && d.issueType) {
    tasks.push({
      query: UPDATE_ISSUE_TYPE,
      variables: () => ({ id: issueId, type: d.issueType!.id }),
      label,
    })
  }
  if (c.fields) {
    for (const v of d.fieldValues) {
      tasks.push({
        query: UPDATE_ITEM_FIELD,
        // `ItemFieldValue` carries its own `dataType` (Task 1), and
        // `chipValue` takes exactly the three fields it reads — so a NUMBER,
        // DATE or ITERATION value re-encodes correctly with no field-list
        // lookup and no fabricated `Chip`.
        variables: () => ({
          project: projectId,
          item: itemId,
          field: v.fieldId,
          value: chipValue(v),
        }),
        label,
      })
    }
  }
  if (c.parent && d.parent) {
    tasks.push({
      query: ADD_SUB_ISSUE,
      variables: () => ({ parent: d.parent!.id, child: issueId }),
      label,
    })
  }
  if (c.blockedBy) {
    for (const b of d.blockedBy) {
      tasks.push({ query: ADD_BLOCKED_BY, variables: () => ({ id: issueId, blocker: b.id }), label })
    }
  }
  if (c.blocking) {
    for (const b of d.blocking) {
      tasks.push({ query: ADD_BLOCKED_BY, variables: () => ({ id: b.id, blocker: issueId }), label })
    }
  }
  return tasks
}
