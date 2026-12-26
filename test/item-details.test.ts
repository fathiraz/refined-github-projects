import { describe, expect, it, test, vi } from 'vitest'
import { fetchItemDetails, ITEM_DETAILS, type ItemDetails, relationRows } from '@/lib/item-details'
import { request } from '@/lib/query-client'

vi.mock('@/lib/query-client', () => ({ request: vi.fn() }))

const baseContent = {
  id: 'I_47',
  number: 47,
  title: '[EPIC] Bug fix production',
  body: 'body',
  state: 'OPEN',
  repository: { id: 'R_1', nameWithOwner: 'fathiraz/nistip' },
  assignees: { nodes: [] },
  labels: { nodes: [] },
  issueType: null,
  milestone: null,
  parent: null,
  subIssuesSummary: { total: 0, completed: 0 },
  subIssues: { nodes: [] },
  blockedBy: { totalCount: 0, nodes: [] },
  blocking: { totalCount: 0, nodes: [] },
}

test('drops GitHub built-in fields (Title, Assignees, …) from fieldValues, since they are unwritable outside draft issues', async () => {
  vi.mocked(request).mockResolvedValue({
    node: {
      id: 'PVTI_1',
      content: baseContent,
      fieldValues: {
        nodes: [
          // The built-in Title field rides on the same shape as a real text field.
          { text: '[EPIC] Bug fix production', field: { id: 'F_title', name: 'Title', dataType: 'TITLE' } },
          { text: 'Estimate', field: { id: 'F_est', name: 'Estimate', dataType: 'TEXT' } },
          { name: 'Todo', optionId: 'O_1', field: { id: 'F_status', name: 'Status', dataType: 'SINGLE_SELECT' } },
        ],
      },
    },
  })

  const details = await fetchItemDetails('PVTI_1')

  expect(details.fieldValues.map((v) => v.fieldId)).toEqual(['F_est', 'F_status'])
})

describe('what the hovercard reads', () => {
  it('asks for sub-issue counts, five sub-issues, avatars and relation totals', () => {
    expect(ITEM_DETAILS).toContain('subIssuesSummary { total completed }')
    expect(ITEM_DETAILS).toContain('subIssues(first: 5) { nodes { id number title state } }')
    expect(ITEM_DETAILS).toContain('assignees(first: 10) { nodes { id login avatarUrl } }')
    expect(ITEM_DETAILS).toContain('blockedBy(first: 20) { totalCount nodes { id number title } }')
    expect(ITEM_DETAILS).toContain('blocking(first: 20) { totalCount nodes { id number title } }')
  })

  it('maps GitHub counts, not the fetched nodes, into the details', async () => {
    vi.mocked(request).mockResolvedValue({
      node: {
        id: 'PVTI_1',
        content: {
          ...baseContent,
          assignees: { nodes: [{ id: 'U_1', login: 'octo', avatarUrl: 'https://example.com/a.png' }] },
          subIssuesSummary: { total: 7, completed: 3 },
          subIssues: { nodes: [{ id: 'I_2', number: 2, title: 'Child', state: 'CLOSED' }] },
          blockedBy: { totalCount: 25, nodes: [{ id: 'I_3', number: 3, title: 'Blocker' }] },
          blocking: { totalCount: 1, nodes: [{ id: 'I_4', number: 4, title: 'Blocked' }] },
        },
        fieldValues: { nodes: [] },
      },
    })

    const d = await fetchItemDetails('PVTI_1')

    expect(d.assignees[0].avatarUrl).toBe('https://example.com/a.png')
    expect(d.subIssues).toEqual({
      total: 7,
      completed: 3,
      nodes: [{ id: 'I_2', number: 2, title: 'Child', state: 'CLOSED' }],
    })
    expect([d.blockedByTotal, d.blockingTotal]).toEqual([25, 1])
  })
})

describe('relationRows', () => {
  const entry = (n: number, state = 'OPEN') => ({ id: `I_${n}`, number: n, title: `Issue ${n}`, state })
  const details = (over: Partial<ItemDetails> = {}): ItemDetails => ({
    itemId: 'PVTI_1',
    contentId: 'I_1',
    number: 1,
    title: 'T',
    body: '',
    state: 'OPEN',
    repo: 'example-org/example-repo',
    repoId: 'R_1',
    assignees: [],
    labels: [],
    issueType: null,
    milestone: null,
    parent: null,
    subIssues: { total: 0, completed: 0, nodes: [] },
    blockedBy: [],
    blockedByTotal: 0,
    blocking: [],
    blockingTotal: 0,
    fieldValues: [],
    ...over,
  })

  it('leaves out every relation the item does not have', () => {
    expect(relationRows(details())).toEqual([])
  })

  it('orders Parent, Sub-issues, Blocked by, Blocking', () => {
    const rows = relationRows(
      details({
        parent: { id: 'I_9', number: 9, title: 'Epic', repo: 'example-org/example-repo' },
        subIssues: { total: 1, completed: 0, nodes: [entry(2)] },
        blockedBy: [{ id: 'I_3', number: 3, title: 'Issue 3' }],
        blockedByTotal: 1,
        blocking: [{ id: 'I_4', number: 4, title: 'Issue 4' }],
        blockingTotal: 1,
      }),
    )
    expect(rows.map((r) => r.label)).toEqual(['Parent', 'Sub-issues · 0/1', 'Blocked by', 'Blocking'])
    expect(rows[0].entries.map((e) => e.text)).toEqual(['#9 Epic'])
  })

  it('shows sub-issue progress from the counts and "+N more" past the fetched five', () => {
    const [row] = relationRows(
      details({ subIssues: { total: 7, completed: 1, nodes: [1, 2, 3, 4, 5].map((n) => entry(n)) } }),
    )
    expect(row.label).toBe('Sub-issues · 1/7')
    expect(row.progress).toBe(14)
    expect(row.entries).toHaveLength(5)
    expect(row.more).toBe(2)
  })

  it('marks a closed sub-issue done and an open one not', () => {
    const [row] = relationRows(
      details({ subIssues: { total: 2, completed: 1, nodes: [entry(2, 'CLOSED'), entry(3)] } }),
    )
    expect(row.entries.map((e) => e.done)).toEqual([true, false])
  })

  it('never stops silently at twenty blockers', () => {
    const blockedBy = Array.from({ length: 20 }, (_, i) => ({ id: `I_${i}`, number: i + 10, title: 'B' }))
    const [row] = relationRows(details({ blockedBy, blockedByTotal: 27 }))
    expect(row.entries).toHaveLength(20)
    expect(row.more).toBe(7)
  })
})

test('refuses an item whose content is not an issue, instead of a TypeError on the repository', async () => {
  // A pull request or a draft matches no `... on Issue` fragment, so its content is `{}`.
  vi.mocked(request).mockResolvedValue({
    node: { id: 'PVTI_2', content: {}, fieldValues: { nodes: [] } },
  })

  await expect(fetchItemDetails('PVTI_2')).rejects.toThrow(
    'Item is not a supported type (must be a GitHub Issue)',
  )
})
