import { describe, expect, it } from 'vitest'
import { defaultChoices, duplicateTasks } from '@/lib/duplicate-plan'
import {
  ADD_BLOCKED_BY,
  ADD_TO_PROJECT,
  CREATE_ISSUE,
  UPDATE_ISSUE_TYPE,
  UPDATE_ITEM_FIELD,
} from '@/lib/github'
import type { ItemDetails } from '@/lib/item-details'

const details: ItemDetails = {
  itemId: 'PVTI_1',
  contentId: 'I_47',
  number: 47,
  title: '[EPIC] Bug fix production',
  body: 'body text',
  state: 'OPEN',
  repo: 'fathiraz/nistip',
  repoId: 'R_1',
  assignees: [{ id: 'U_1', login: 'fathiraz', avatarUrl: 'https://example.com/a.png' }],
  labels: [{ id: 'LA_1', name: 'documentation', color: '0075ca' }],
  issueType: { id: 'IT_1', name: 'Bug', color: 'RED' },
  milestone: { id: 'MI_1', title: 'v2' },
  parent: { id: 'I_9', number: 9, title: 'Parent', repo: 'fathiraz/nistip' },
  subIssues: { total: 0, completed: 0, nodes: [] },
  blockedBy: [{ id: 'I_12', number: 12, title: 'Blocker' }],
  blockedByTotal: 1,
  blocking: [{ id: 'I_13', number: 13, title: 'Blocked' }],
  blockingTotal: 1,
  fieldValues: [
    {
      fieldId: 'F_status',
      fieldName: 'Status',
      dataType: 'SINGLE_SELECT',
      display: 'Todo',
      optionId: 'O_todo',
      color: 'GRAY',
    },
    { fieldId: 'F_est', fieldName: 'Estimate', dataType: 'NUMBER', display: '3', optionId: null },
  ],
}

describe('defaultChoices', () => {
  it('carries everything over except the relationships, which start off', () => {
    const c = defaultChoices(details)
    expect(c.title).toBe('[EPIC] Bug fix production (copy)')
    expect([c.body, c.assignees, c.labels, c.issueType, c.fields]).toEqual([
      true, true, true, true, true,
    ])
    expect([c.parent, c.blockedBy, c.blocking]).toEqual([false, false, false])
    const queries = duplicateTasks(details, c, 'PVT_1').map((t) => t.query)
    expect(queries).not.toContain(ADD_BLOCKED_BY)
    expect(queries.some((q) => q.includes('addSubIssue'))).toBe(false)
  })
})

describe('duplicateTasks', () => {
  it('creates, attaches, then writes every carried-over field in order', () => {
    const tasks = duplicateTasks(details, defaultChoices(details), 'PVT_1')
    expect(tasks[0].query).toBe(CREATE_ISSUE)
    expect(tasks[0].variables).toEqual({
      repo: 'R_1',
      title: '[EPIC] Bug fix production (copy)',
      body: 'body text',
      assignees: ['U_1'],
      labels: ['LA_1'],
    })
    expect(tasks.some((t) => t.query === ADD_TO_PROJECT)).toBe(true)
    expect(tasks.filter((t) => t.query === UPDATE_ITEM_FIELD)).toHaveLength(2)
  })

  it('resolves the new ids through the thunks, not through a second fetch', () => {
    const tasks = duplicateTasks(details, defaultChoices(details), 'PVT_1')
    const attach = tasks.find((t) => t.query === ADD_TO_PROJECT)!
    tasks[0].onData?.({ createIssue: { issue: { id: 'I_new', number: 99 } } })
    expect((attach.variables as () => Record<string, unknown>)()).toEqual({
      project: 'PVT_1',
      content: 'I_new',
    })

    attach.onData?.({ addProjectV2ItemById: { item: { id: 'PVTI_new' } } })
    const field = tasks.find((t) => t.query === UPDATE_ITEM_FIELD)!
    expect((field.variables as () => Record<string, unknown>)()).toEqual({
      project: 'PVT_1',
      item: 'PVTI_new',
      field: 'F_status',
      value: { singleSelectOptionId: 'O_todo' },
    })
  })

  it('drops every write the user toggled off', () => {
    const off = { ...defaultChoices(details), labels: false, fields: false, blockedBy: false, blocking: false }
    const tasks = duplicateTasks(details, off, 'PVT_1')
    expect(tasks.filter((t) => t.query === UPDATE_ITEM_FIELD)).toHaveLength(0)
    expect(tasks[0].variables).toMatchObject({ labels: undefined })
  })

  it('links the parent only when asked, and as a sub-issue of the original parent', () => {
    const tasks = duplicateTasks(details, { ...defaultChoices(details), parent: true }, 'PVT_1')
    tasks[0].onData?.({ createIssue: { issue: { id: 'I_new', number: 99 } } })
    const link = tasks.find((t) => t.query.includes('addSubIssue'))!
    expect((link.variables as () => Record<string, unknown>)()).toEqual({
      parent: 'I_9',
      child: 'I_new',
    })
  })

  it('recreates Blocked by and Blocking on the copy in the source direction', () => {
    const on = { ...defaultChoices(details), blockedBy: true, blocking: true }
    const tasks = duplicateTasks(details, on, 'PVT_1')
    tasks[0].onData?.({ createIssue: { issue: { id: 'I_new' } } })
    const links = tasks.filter((t) => t.query === ADD_BLOCKED_BY)
    expect(links.map((t) => (t.variables as () => unknown)())).toEqual([
      { id: 'I_new', blocker: 'I_12' },
      { id: 'I_13', blocker: 'I_new' },
    ])
  })

  it('gives the copy the source issue type once it exists', () => {
    const tasks = duplicateTasks(details, defaultChoices(details), 'PVT_1')
    tasks[0].onData?.({ createIssue: { issue: { id: 'I_new' } } })
    const type = tasks.find((t) => t.query === UPDATE_ISSUE_TYPE)!
    expect((type.variables as () => unknown)()).toEqual({ id: 'I_new', type: 'IT_1' })
    expect(tasks[0].variables).not.toHaveProperty('type')
    const off = duplicateTasks(details, { ...defaultChoices(details), issueType: false }, 'PVT_1')
    expect(off.some((t) => t.query === UPDATE_ISSUE_TYPE)).toBe(false)
  })
})
