import { type Chip, chipValue } from '@/lib/command-bar'
import { ADD_TO_PROJECT, CREATE_ISSUE, UPDATE_ITEM_FIELD } from '@/lib/github'
import type { WriteTask } from '@/lib/write-queue'

export interface IssueDraft {
  repoId: string
  title: string
  body: string
  assigneeIds: string[]
  labelIds: string[]
  chips: Chip[]
}

/**
 * Mockup 1f: "Fields — applied after issue created." That sequencing is not a
 * nicety, it is forced — a project field value needs a ProjectV2Item id, which
 * does not exist until the issue is attached.
 *
 * `createIssue` is deliberately not retried on anything but a rate limit:
 * `shouldRetry` in query-client.ts only retries `GithubRateLimitError`, so a
 * 5xx after a successful create can never produce a duplicate issue.
 */
export function createIssueTasks(draft: IssueDraft, projectId: string): WriteTask[] {
  let itemId = ''
  let issueId = ''
  const label = draft.title

  return [
    {
      query: CREATE_ISSUE,
      variables: {
        repo: draft.repoId,
        title: draft.title,
        body: draft.body,
        assignees: draft.assigneeIds,
        labels: draft.labelIds,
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
    ...draft.chips.map((c) => ({
      query: UPDATE_ITEM_FIELD,
      variables: () => ({
        project: projectId,
        item: itemId,
        field: c.fieldId,
        value: chipValue(c),
      }),
      label,
    })),
  ]
}
