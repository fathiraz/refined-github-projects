import { describe, expect, it } from 'vitest'
import {
  CONFIRM_WORD,
  DELETE_RUN,
  deleteConfirmed,
  planDelete,
  snapshotDelete,
  TYPED_CONFIRM_FROM,
} from '@/lib/delete-plan'
import { DELETE_ITEM, type ProjectItem } from '@/lib/github'
import { itemKey } from '@/lib/project-table-dom'
import { snapshotStale } from '@/lib/review-snapshot'

const item = (n: number, patch: Partial<ProjectItem> = {}): ProjectItem => ({
  itemId: `PVTI_${n}`,
  contentId: `CONTENT_${n}`,
  number: n,
  title: `Example task ${n}`,
  typename: 'Issue',
  repo: 'example-org/repo-a',
  repoId: 'R_a',
  ...patch,
})

const items = (count: number) => Array.from({ length: count }, (_, i) => item(i + 1))
const keys = (list: readonly ProjectItem[]) => new Set(list.map(itemKey))

describe('the delete mutation', () => {
  it('removes a project item by project id and item id, nothing else', () => {
    expect(DELETE_ITEM).toContain('deleteProjectV2Item')
    expect(DELETE_ITEM).toContain('projectId: $project')
    expect(DELETE_ITEM).toContain('itemId: $item')
    // Deleting the issue itself is a different mutation, and not what this verb does.
    expect(DELETE_ITEM).not.toMatch(/deleteIssue|closeIssue/)
  })

  it('names its queue run so the card reads Bulk delete and Removing', () => {
    expect(DELETE_RUN).toEqual({ title: 'Bulk delete', verb: 'Removing', exclusive: true })
  })
})

describe('planDelete', () => {
  it('makes one write per item, titled after it', () => {
    const tasks = planDelete(items(3), 'PVT_1')
    expect(tasks.map((t) => t.label)).toEqual([
      'Example task 1',
      'Example task 2',
      'Example task 3',
    ])
    expect(tasks.every((t) => t.query === DELETE_ITEM)).toBe(true)
  })

  it('sends the project item id, never the issue id', () => {
    const [task] = planDelete([item(7)], 'PVT_1')
    expect(task.variables).toEqual({ project: 'PVT_1', item: 'PVTI_7' })
    expect(JSON.stringify(task.variables)).not.toContain('CONTENT_7')
  })

  it('plans nothing for an empty selection', () => {
    expect(planDelete([], 'PVT_1')).toEqual([])
  })
})

describe('deleteConfirmed', () => {
  it('never confirms zero items', () => {
    expect(deleteConfirmed(0, '')).toBe(false)
    expect(deleteConfirmed(0, CONFIRM_WORD)).toBe(false)
  })

  it('needs no typing below the threshold', () => {
    expect(deleteConfirmed(1, '')).toBe(true)
    expect(deleteConfirmed(TYPED_CONFIRM_FROM - 1, '')).toBe(true)
  })

  it('needs the exact lowercase word from ten items on', () => {
    expect(TYPED_CONFIRM_FROM).toBe(10)
    expect(deleteConfirmed(10, '')).toBe(false)
    expect(deleteConfirmed(10, 'delet')).toBe(false)
    expect(deleteConfirmed(10, 'Delete')).toBe(false)
    expect(deleteConfirmed(10, ' delete')).toBe(false)
    expect(deleteConfirmed(10, 'delete ')).toBe(false)
    expect(deleteConfirmed(10, 'delete')).toBe(true)
    expect(deleteConfirmed(143, 'delete')).toBe(true)
  })
})

describe('snapshotDelete', () => {
  it('plans only the selected items that are loaded, in board order', () => {
    const all = items(5)
    const snap = snapshotDelete({
      projectId: 'PVT_1',
      items: all,
      selected: new Set([itemKey(all[3]), itemKey(all[1])]),
    })
    expect(snap.tasks.map((t) => t.label)).toEqual(['Example task 2', 'Example task 4'])
    expect(snap.unresolved).toBe(0)
  })

  it('counts selected keys that match no loaded item, and never deletes them', () => {
    const all = items(2)
    const snap = snapshotDelete({
      projectId: 'PVT_1',
      items: all,
      selected: new Set([...keys(all), 'example-org/repo-z#99']),
    })
    expect(snap.tasks).toHaveLength(2)
    expect(snap.unresolved).toBe(1)
  })

  it('counts the pull requests among the items it will delete', () => {
    const all = [
      item(1),
      item(2, { typename: 'PullRequest' }),
      item(3, { typename: 'PullRequest' }),
    ]
    const snap = snapshotDelete({ projectId: 'PVT_1', items: all, selected: keys(all) })
    expect(snap.pullRequests).toBe(2)
    expect(snap.tasks).toHaveLength(3)
  })

  it('tells two repositories apart when they share an issue number', () => {
    const a = item(12, { repo: 'example-org/repo-a', itemId: 'PVTI_a' })
    const b = item(12, { repo: 'example-org/repo-b', itemId: 'PVTI_b' })
    const snap = snapshotDelete({
      projectId: 'PVT_1',
      items: [a, b],
      selected: new Set([itemKey(b)]),
    })
    expect(snap.tasks.map((t) => t.variables)).toEqual([{ project: 'PVT_1', item: 'PVTI_b' }])
  })

  it('plans nothing until the project id is known', () => {
    const all = items(2)
    const snap = snapshotDelete({ projectId: undefined, items: all, selected: keys(all) })
    expect(snap.tasks).toEqual([])
  })
})

describe('snapshotStale', () => {
  const all = items(4)
  const open = () =>
    snapshotDelete({ projectId: 'PVT_1', items: all, selected: keys(all.slice(0, 2)) })

  it('stays fresh while the selection and the project are the same', () => {
    expect(snapshotStale(open(), { projectId: 'PVT_1', selected: keys(all.slice(0, 2)) })).toBe(
      false,
    )
  })

  it('is stale when one selected item is swapped for another of the same count', () => {
    const swapped = new Set([itemKey(all[0]), itemKey(all[2])])
    expect(swapped.size).toBe(2)
    expect(snapshotStale(open(), { projectId: 'PVT_1', selected: swapped })).toBe(true)
  })

  it('is stale when an item is added to or dropped from the selection', () => {
    expect(snapshotStale(open(), { projectId: 'PVT_1', selected: keys(all.slice(0, 3)) })).toBe(
      true,
    )
    expect(snapshotStale(open(), { projectId: 'PVT_1', selected: keys(all.slice(0, 1)) })).toBe(
      true,
    )
    expect(snapshotStale(open(), { projectId: 'PVT_1', selected: new Set() })).toBe(true)
  })

  it('is stale when another project is open', () => {
    expect(snapshotStale(open(), { projectId: 'PVT_2', selected: keys(all.slice(0, 2)) })).toBe(
      true,
    )
  })

  it('is stale when the project id only arrives after the step opened', () => {
    const early = snapshotDelete({
      projectId: undefined,
      items: [],
      selected: keys(all.slice(0, 2)),
    })
    expect(snapshotStale(early, { projectId: 'PVT_1', selected: keys(all.slice(0, 2)) })).toBe(true)
  })

  it('does not care about the order the selection was made in', () => {
    const reversed = new Set([itemKey(all[1]), itemKey(all[0])])
    expect(snapshotStale(open(), { projectId: 'PVT_1', selected: reversed })).toBe(false)
  })
})
