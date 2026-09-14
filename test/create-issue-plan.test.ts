import { describe, expect, it } from 'vitest'
import { pickItemId, projectFieldTasks } from '@/lib/create-issue-plan'
import { UPDATE_ITEM_FIELD } from '@/lib/github'

const chips = [
  { fieldId: 'F_status', fieldName: 'Status', dataType: 'SINGLE_SELECT', optionId: 'O_prog', display: 'In progress' },
  { fieldId: 'F_due', fieldName: 'Due', dataType: 'DATE', optionId: null, display: '2026-01-31' },
]

describe('pickItemId', () => {
  it('picks the item belonging to this project, not another one', () => {
    const data = {
      repository: {
        issue: {
          projectItems: {
            nodes: [
              { id: 'PVTI_other', project: { id: 'PVT_other' } },
              { id: 'PVTI_ours', project: { id: 'PVT_1' } },
            ],
          },
        },
      },
    }
    expect(pickItemId(data, 'PVT_1')).toBe('PVTI_ours')
  })

  it('returns an empty string when the issue never joined this project', () => {
    const data = { repository: { issue: { projectItems: { nodes: [] } } } }
    expect(pickItemId(data, 'PVT_1')).toBe('')
  })

  it('returns an empty string when the issue itself is missing', () => {
    expect(pickItemId({ repository: { issue: null } }, 'PVT_1')).toBe('')
    expect(pickItemId({}, 'PVT_1')).toBe('')
  })
})

describe('projectFieldTasks', () => {
  it('emits one field write per chip against the resolved item id', () => {
    const tasks = projectFieldTasks('PVTI_ours', 'PVT_1', chips, '#121')
    expect(tasks.map((t) => t.query)).toEqual([UPDATE_ITEM_FIELD, UPDATE_ITEM_FIELD])
    expect(tasks[0].variables).toEqual({
      project: 'PVT_1',
      item: 'PVTI_ours',
      field: 'F_status',
      value: { singleSelectOptionId: 'O_prog' },
    })
    expect(tasks[1].variables).toEqual({
      project: 'PVT_1',
      item: 'PVTI_ours',
      field: 'F_due',
      value: { date: '2026-01-31' },
    })
  })

  it('labels every task with the issue number, so the queue card reads sensibly', () => {
    expect(projectFieldTasks('PVTI_ours', 'PVT_1', chips, '#121').every((t) => t.label === '#121')).toBe(true)
  })

  it('emits nothing when no field was set', () => {
    expect(projectFieldTasks('PVTI_ours', 'PVT_1', [], '#121')).toEqual([])
  })
})
