import { describe, expect, it } from 'vitest'
import { createIssueTasks } from '@/lib/create-issue-plan'
import { ADD_TO_PROJECT, CREATE_ISSUE, UPDATE_ITEM_FIELD } from '@/lib/github'

const draft = {
  repoId: 'R_1',
  title: 'ticket with dynamic fields',
  body: 'Describe work…',
  assigneeIds: ['U_1'],
  labelIds: ['LA_1'],
  chips: [
    { fieldId: 'F_status', fieldName: 'Status', dataType: 'SINGLE_SELECT', optionId: 'O_prog', display: 'In progress' },
    { fieldId: 'F_size', fieldName: 'Size', dataType: 'SINGLE_SELECT', optionId: 'O_xs', display: 'XS' },
  ],
}

describe('createIssueTasks', () => {
  it('creates, attaches, then applies one write per field chip', () => {
    const tasks = createIssueTasks(draft, 'PVT_1')
    expect(tasks.map((t) => t.query)).toEqual([
      CREATE_ISSUE,
      ADD_TO_PROJECT,
      UPDATE_ITEM_FIELD,
      UPDATE_ITEM_FIELD,
    ])
    expect(tasks[0].variables).toEqual({
      repo: 'R_1',
      title: 'ticket with dynamic fields',
      body: 'Describe work…',
      assignees: ['U_1'],
      labels: ['LA_1'],
    })
  })

  it('threads the new item id into every field write', () => {
    const tasks = createIssueTasks(draft, 'PVT_1')
    tasks[0].onData?.({ createIssue: { issue: { id: 'I_new', number: 99 } } })
    tasks[1].onData?.({ addProjectV2ItemById: { item: { id: 'PVTI_new' } } })
    expect((tasks[2].variables as () => Record<string, unknown>)()).toEqual({
      project: 'PVT_1',
      item: 'PVTI_new',
      field: 'F_status',
      value: { singleSelectOptionId: 'O_prog' },
    })
  })

  it('labels every task with the issue title, so the queue card reads sensibly', () => {
    expect(createIssueTasks(draft, 'PVT_1').every((t) => t.label === draft.title)).toBe(true)
  })
})
