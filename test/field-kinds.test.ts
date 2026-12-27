import { describe, expect, it } from 'vitest'
import type { Chip } from '@/lib/command-bar'
import {
  ADD_BLOCKED_BY,
  ADD_LABELS,
  REMOVE_LABELS,
  UPDATE_ISSUE_TITLE,
  UPDATE_ITEM_FIELD,
  UPDATE_PR_TITLE,
} from '@/lib/github'
import type { ProjectItem } from '@/lib/github'
import {
  NATIVE_FIELDS,
  chipKey,
  distinctRepos,
  editorOf,
  pushRecent,
  sectionOf,
  tasksForChip,
} from '@/lib/field-kinds'

const issue: ProjectItem = {
  itemId: 'I_item',
  number: 47,
  contentId: 'I_content',
  title: 'Bug fix production',
  typename: 'Issue',
  repo: 'fathiraz/nistip',
  repoId: 'R_1',
}
const pr: ProjectItem = { ...issue, itemId: 'P_item', contentId: 'P_content', typename: 'PullRequest' }

const chip = (over: Partial<Chip>): Chip => ({
  fieldId: 'rgp:title',
  fieldName: 'Title',
  dataType: 'RGP_TITLE',
  optionId: null,
  display: 'x',
  ...over,
})

describe('tasksForChip', () => {
  it('routes a project field through updateProjectV2ItemFieldValue', () => {
    const [task] = tasksForChip(
      chip({ fieldId: 'F_status', fieldName: 'Status', dataType: 'SINGLE_SELECT', optionId: 'O_todo', display: 'Todo' }),
      issue,
      'PVT_1',
    )
    expect(task.query).toBe(UPDATE_ITEM_FIELD)
    expect(task.variables).toEqual({
      project: 'PVT_1',
      item: 'I_item',
      field: 'F_status',
      value: { singleSelectOptionId: 'O_todo' },
    })
    expect(task.label).toBe('Bug fix production')
  })

  it('sends a title edit to the right mutation for each content type', () => {
    expect(tasksForChip(chip({ display: 'new' }), issue, 'PVT_1')[0].query).toBe(UPDATE_ISSUE_TITLE)
    expect(tasksForChip(chip({ display: 'new' }), pr, 'PVT_1')[0].query).toBe(UPDATE_PR_TITLE)
  })

  it('flips add and remove for a multi-value field', () => {
    const label = { fieldId: 'rgp:labels', fieldName: 'Labels', dataType: 'RGP_LABELS', optionId: 'LA_1', display: 'bug' }
    expect(tasksForChip(chip({ ...label, mode: 'add' }), issue, 'PVT_1')[0].query).toBe(ADD_LABELS)
    expect(tasksForChip(chip({ ...label, mode: 'remove' }), issue, 'PVT_1')[0].query).toBe(REMOVE_LABELS)
  })

  it('swaps the argument order for a blocking chip, because it is the same edge', () => {
    const args = { fieldId: 'rgp:blockedBy', fieldName: 'Blocked by', optionId: 'I_other', display: '#12', mode: 'add' as const }
    const blocked = tasksForChip(chip({ ...args, dataType: 'RGP_BLOCKED_BY' }), issue, 'PVT_1')[0]
    const blocking = tasksForChip(chip({ ...args, dataType: 'RGP_BLOCKING' }), issue, 'PVT_1')[0]
    expect(blocked.query).toBe(ADD_BLOCKED_BY)
    expect(blocked.variables).toEqual({ id: 'I_content', blocker: 'I_other' })
    expect(blocking.query).toBe(ADD_BLOCKED_BY)
    expect(blocking.variables).toEqual({ id: 'I_other', blocker: 'I_content' })
  })

  it('writes nothing for an item that is its own parent, blocker or blocked item', () => {
    for (const dataType of ['RGP_PARENT', 'RGP_BLOCKED_BY', 'RGP_BLOCKING']) {
      for (const mode of ['add', 'remove'] as const) {
        const own = chip({ dataType, optionId: issue.contentId, display: '#47', mode })
        expect(tasksForChip(own, issue, 'PVT_1')).toEqual([])
        expect(tasksForChip({ ...own, optionId: 'I_other' }, issue, 'PVT_1')).toHaveLength(1)
      }
    }
  })

  it('skips an issue-only field on a pull request instead of writing garbage', () => {
    expect(tasksForChip(chip({ dataType: 'RGP_ISSUE_TYPE', optionId: 'IT_1' }), pr, 'PVT_1')).toEqual([])
    expect(tasksForChip(chip({ dataType: 'RGP_BLOCKED_BY', optionId: 'I_o', mode: 'add' }), pr, 'PVT_1')).toEqual([])
  })
})

describe('field metadata', () => {
  it('exposes every requested native and relationship field', () => {
    expect(NATIVE_FIELDS.map((f) => f.name)).toEqual([
      'Title', 'Description', 'Comment', 'Assignees', 'Labels', 'Issue type',
      'Parent', 'Blocked by', 'Blocking',
    ])
  })

  it('sorts fields into the mockup 2d sections', () => {
    expect(sectionOf(NATIVE_FIELDS[3])).toBe('Issue properties')
    expect(sectionOf(NATIVE_FIELDS[7])).toBe('Relationships')
    expect(sectionOf({ id: 'F_1', name: 'Status', dataType: 'SINGLE_SELECT', options: [] })).toBe('Project fields')
  })

  describe('recent fields', () => {
    it('pins a recent field to Recent instead of its own section', () => {
      const status = { id: 'F_1', name: 'Status', dataType: 'SINGLE_SELECT', options: [] }
      expect(sectionOf(status)).toBe('Project fields')
      expect(sectionOf(status, ['F_1'])).toBe('Recent')
    })

    it('puts the newest field first and caps the list at three', () => {
      expect(pushRecent(['a', 'b'], ['c'])).toEqual(['c', 'a', 'b'])
      expect(pushRecent(['a', 'b', 'c'], ['d'])).toEqual(['d', 'a', 'b'])
      expect(pushRecent([], ['a', 'b', 'c', 'd'])).toHaveLength(3)
    })

    it('promotes a field already in the list without duplicating it', () => {
      expect(pushRecent(['a', 'b'], ['b'])).toEqual(['b', 'a'])
    })
  })

  it('gives every field an editor, and none to a field with no way to pick a value', () => {
    expect(editorOf(NATIVE_FIELDS[0])).toBe('line')
    expect(editorOf(NATIVE_FIELDS[1])).toBe('multiline')
    expect(editorOf(NATIVE_FIELDS[4])).toBe('label')
    expect(editorOf({ id: 'F_1', name: 'Status', dataType: 'SINGLE_SELECT', options: [{ id: 'O', name: 'Todo' }] })).toBe('options')
    expect(editorOf({ id: 'F_2', name: 'Empty', dataType: 'SINGLE_SELECT', options: [] })).toBe('none')
  })
})

describe('chipKey', () => {
  it('separates two values of the same multi-value field', () => {
    const a = chip({ fieldId: 'rgp:labels', dataType: 'RGP_LABELS', optionId: 'LA_1', mode: 'add' })
    const b = chip({ fieldId: 'rgp:labels', dataType: 'RGP_LABELS', optionId: 'LA_1', mode: 'remove' })
    const c = chip({ fieldId: 'rgp:labels', dataType: 'RGP_LABELS', optionId: 'LA_2', mode: 'add' })
    expect(new Set([chipKey(a), chipKey(b), chipKey(c)]).size).toBe(3)
  })
})

describe('distinctRepos', () => {
  it('collapses a selection to its repositories', () => {
    const other = { ...issue, repo: 'fathiraz/other', repoId: 'R_2' }
    expect(distinctRepos([issue, pr, other])).toEqual([
      { id: 'R_1', repo: 'fathiraz/nistip' },
      { id: 'R_2', repo: 'fathiraz/other' },
    ])
  })
})
