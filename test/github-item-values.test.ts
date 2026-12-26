import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ITEM_VALUES, fetchItemValues, fetchProject } from '@/lib/github'
import { request } from '@/lib/query-client'

vi.mock('@/lib/query-client', () => ({ request: vi.fn() }))

const idField = (id: string) => ({ field: { id } })
const node = (n: number, over: Record<string, unknown> = {}) => ({
  __typename: 'ProjectV2Item',
  id: `PVTI_${n}`,
  content: {
    __typename: 'Issue',
    title: `Example task ${n}`,
    repository: { nameWithOwner: 'example-org/example-repo' },
    assignees: { pageInfo: { hasNextPage: false }, nodes: [{ login: 'octocat' }] },
    labels: { pageInfo: { hasNextPage: false }, nodes: [{ name: 'bug' }, { name: 'p1' }] },
  },
  fieldValues: { pageInfo: { hasNextPage: false }, nodes: [] },
  ...over,
})
const response = (...nodes: unknown[]) => ({ nodes })
const ids = (count: number) => Array.from({ length: count }, (_, i) => `PVTI_${i + 1}`)

beforeEach(() => {
  vi.mocked(request).mockReset()
})

describe('the item values query', () => {
  it('asks for a hundred ids, fifty field values, and every connection page flag', () => {
    expect(ITEM_VALUES).toContain('nodes(ids: $ids)')
    expect(ITEM_VALUES).toContain('fieldValues(first: 50)')
    expect(ITEM_VALUES).toContain('... on Assignable')
    expect(ITEM_VALUES).toContain('... on Labelable')
    // Assignees come through Assignable; the user-field branch only cost points.
    expect(ITEM_VALUES).not.toContain('ProjectV2ItemFieldUserValue')
    // The built-in date, parent and sub-issue fields are not field values: they live on the content.
    for (const name of ['createdAt', 'updatedAt', 'closedAt', 'parent { title }']) {
      expect(ITEM_VALUES).toContain(name)
    }
    expect(ITEM_VALUES).toContain('subIssuesSummary { total completed }')
    const connections = ITEM_VALUES.match(/\w+\(first: \d+\)/g) ?? []
    const pageFlags = ITEM_VALUES.match(/pageInfo \{ hasNextPage \}/g) ?? []
    expect(pageFlags.length).toBe(connections.length)
  })
})

const content = (over: Record<string, unknown>) =>
  node(1, { content: { ...node(1).content, ...over } })

describe('the built-in fields read from the content', () => {
  const issue = {
    createdAt: '2026-01-05T09:00:00Z',
    updatedAt: '2026-02-06T10:30:00Z',
    closedAt: null,
    parent: { title: 'Example epic' },
    subIssuesSummary: { total: 4, completed: 1 },
  }

  it('reads an issue as the ISO dates GitHub sent, the parent title and completed / total', async () => {
    vi.mocked(request).mockResolvedValueOnce(response(content(issue)) as never)
    expect((await fetchItemValues(['PVTI_1']))[0]).toMatchObject({
      created: '2026-01-05T09:00:00Z',
      updated: '2026-02-06T10:30:00Z',
      closed: '',
      parent: 'Example epic',
      subIssues: '1 / 4',
    })
  })

  it('reads a closed issue with its closed date, and an issue with no parent as empty', async () => {
    vi.mocked(request).mockResolvedValueOnce(
      response(content({ ...issue, closedAt: '2026-03-01T00:00:00Z', parent: null })) as never,
    )
    expect((await fetchItemValues(['PVTI_1']))[0]).toMatchObject({
      closed: '2026-03-01T00:00:00Z',
      parent: '',
    })
  })

  it('reads no sub-issues progress when the issue has none', async () => {
    vi.mocked(request).mockResolvedValueOnce(
      response(content({ ...issue, subIssuesSummary: { total: 0, completed: 0 } })) as never,
    )
    expect((await fetchItemValues(['PVTI_1']))[0].subIssues).toBe('')
  })

  it('gives a pull request its own dates and nothing for parent or sub-issues', async () => {
    vi.mocked(request).mockResolvedValueOnce(
      response(
        content({
          __typename: 'PullRequest',
          createdAt: '2026-01-07T09:00:00Z',
          updatedAt: '2026-01-08T09:00:00Z',
          closedAt: '2026-01-09T09:00:00Z',
        }),
      ) as never,
    )
    expect((await fetchItemValues(['PVTI_1']))[0]).toMatchObject({
      created: '2026-01-07T09:00:00Z',
      updated: '2026-01-08T09:00:00Z',
      closed: '2026-01-09T09:00:00Z',
      parent: '',
      subIssues: '',
    })
  })
})

const fieldValues = (...nodes: unknown[]) =>
  node(1, { fieldValues: { pageInfo: { hasNextPage: false }, nodes } })

describe('the value types GitHub added', () => {
  it('reads a multi-select as its option names', async () => {
    vi.mocked(request).mockResolvedValueOnce(
      response(
        fieldValues({
          __typename: 'ProjectV2ItemFieldMultiSelectValue',
          options: [{ name: 'A' }, { name: 'B' }],
          ...idField('F_multi'),
        }),
      ) as never,
    )
    expect((await fetchItemValues(['PVTI_1']))[0].values).toEqual({ F_multi: 'A, B' })
  })

  it('reads the issue type name, and nothing for a pull request or an untyped issue', async () => {
    vi.mocked(request)
      .mockResolvedValueOnce(response(content({ issueType: { name: 'Bug' } })) as never)
      .mockResolvedValueOnce(response(content({ issueType: null })) as never)
      .mockResolvedValueOnce(response(content({ __typename: 'PullRequest' })) as never)
    expect((await fetchItemValues(['PVTI_1']))[0].issueType).toBe('Bug')
    expect((await fetchItemValues(['PVTI_1']))[0].issueType).toBe('')
    expect((await fetchItemValues(['PVTI_1']))[0].issueType).toBe('')
  })

  it('reads each of the five issue field members, and keeps a number a number', async () => {
    const issueField = (id: string, issueFieldValue: unknown) => ({
      __typename: 'ProjectV2ItemIssueFieldValue',
      issueFieldValue,
      ...idField(id),
    })
    vi.mocked(request).mockResolvedValueOnce(
      response(
        fieldValues(
          issueField('F_text', { __typename: 'IssueFieldTextValue', textValue: 'hello' }),
          issueField('F_date', { __typename: 'IssueFieldDateValue', dateValue: '2026-01-05' }),
          issueField('F_num', { __typename: 'IssueFieldNumberValue', numberValue: -5 }),
          issueField('F_one', { __typename: 'IssueFieldSingleSelectValue', name: 'High' }),
          issueField('F_many', { __typename: 'IssueFieldMultiSelectValue', multiValue: 'x, y' }),
          issueField('F_none', { __typename: 'IssueFieldMultiSelectValue', multiValue: null }),
          issueField('F_unset', null),
        ),
      ) as never,
    )
    const { values } = (await fetchItemValues(['PVTI_1']))[0]
    expect(values).toEqual({
      F_text: 'hello',
      F_date: '2026-01-05',
      F_num: -5,
      F_one: 'High',
      F_many: 'x, y',
    })
    expect(typeof values.F_num).toBe('number')
  })

  it('reads an enterprise team reviewer by its name', async () => {
    vi.mocked(request).mockResolvedValueOnce(
      response(
        fieldValues({
          __typename: 'ProjectV2ItemFieldReviewerValue',
          reviewers: {
            pageInfo: { hasNextPage: false },
            nodes: [{ login: 'hubot' }, { name: 'example-enterprise-team' }],
          },
          ...idField('F_rev'),
        }),
      ) as never,
    )
    expect((await fetchItemValues(['PVTI_1']))[0].values.F_rev).toBe(
      'hubot, example-enterprise-team',
    )
  })

  it('asks for every one of those, with the issue field values aliased so they can merge', () => {
    expect(ITEM_VALUES).toContain('... on ProjectV2ItemFieldMultiSelectValue')
    expect(ITEM_VALUES).toContain('issueType { name }')
    expect(ITEM_VALUES).toContain('... on EnterpriseTeam { name }')
    expect(ITEM_VALUES).toContain('... on ProjectV2ItemIssueFieldValue')
    // IssueField*Value.value is a String!, a Float! and a nullable String; un-aliased they
    // cannot share a selection set and GitHub would reject the whole query.
    const start = ITEM_VALUES.indexOf('issueFieldValue {')
    const block = ITEM_VALUES.slice(start, ITEM_VALUES.indexOf('}\n          }', start))
    for (const fragment of [
      'IssueFieldTextValue { textValue: value }',
      'IssueFieldDateValue { dateValue: value }',
      'IssueFieldNumberValue { numberValue: value }',
      'IssueFieldSingleSelectValue { name }',
      'IssueFieldMultiSelectValue { multiValue: value }',
    ]) {
      expect(block).toContain(`... on ${fragment}`)
    }
    const values = [...block.matchAll(/\bvalue\b/g)]
    expect(values).toHaveLength(4)
    for (const m of values) expect(block.slice(m.index! - 2, m.index!)).toBe(': ')
  })
})

describe('the reviewer fragment', () => {
  it('covers every member of the requested-reviewer union, bots included', () => {
    const reviewers = ITEM_VALUES.slice(ITEM_VALUES.indexOf('reviewers(first'))
    for (const member of ['User', 'Team', 'Mannequin', 'Bot']) {
      expect(reviewers.slice(0, reviewers.indexOf('field {'))).toContain(`... on ${member} {`)
    }
  })
})

describe('fetchItemValues', () => {
  it('reads the title, repository, assignees, labels and typed field values', async () => {
    vi.mocked(request).mockResolvedValueOnce(
      response(
        node(1, {
          fieldValues: {
            pageInfo: { hasNextPage: false },
            nodes: [
              { __typename: 'ProjectV2ItemFieldTextValue', text: 'hello', ...idField('F_text') },
              { __typename: 'ProjectV2ItemFieldNumberValue', number: -5, ...idField('F_num') },
              {
                __typename: 'ProjectV2ItemFieldDateValue',
                date: '2026-01-05',
                ...idField('F_date'),
              },
              {
                __typename: 'ProjectV2ItemFieldSingleSelectValue',
                name: 'Todo',
                ...idField('F_sel'),
              },
              {
                __typename: 'ProjectV2ItemFieldIterationValue',
                title: 'Sprint 3',
                ...idField('F_it'),
              },
              {
                __typename: 'ProjectV2ItemFieldMilestoneValue',
                milestone: { title: 'v2' },
                ...idField('F_ms'),
              },
              {
                __typename: 'ProjectV2ItemFieldPullRequestValue',
                pullRequests: {
                  pageInfo: { hasNextPage: false },
                  nodes: [{ number: 12 }, { number: 15 }],
                },
                ...idField('F_pr'),
              },
              {
                __typename: 'ProjectV2ItemFieldReviewerValue',
                reviewers: {
                  pageInfo: { hasNextPage: false },
                  nodes: [{ login: 'hubot' }, { name: 'example-team' }, { login: 'copilot-bot' }],
                },
                ...idField('F_rev'),
              },
            ],
          },
        }),
      ) as never,
    )
    const [item] = await fetchItemValues(['PVTI_1'])
    expect(item).toEqual({
      id: 'PVTI_1',
      title: 'Example task 1',
      repository: 'example-org/example-repo',
      assignees: ['octocat'],
      labels: ['bug', 'p1'],
      created: '',
      updated: '',
      closed: '',
      parent: '',
      subIssues: '',
      issueType: '',
      values: {
        F_text: 'hello',
        F_num: -5,
        F_date: '2026-01-05',
        F_sel: 'Todo',
        F_it: 'Sprint 3',
        F_ms: 'v2',
        F_pr: '#12, #15',
        F_rev: 'hubot, example-team, copilot-bot',
      },
    })
    expect(typeof item.values.F_num).toBe('number')
  })

  it('leaves out a value type it does not know, so its field reads as empty', async () => {
    vi.mocked(request).mockResolvedValueOnce(
      response(
        node(1, {
          fieldValues: {
            pageInfo: { hasNextPage: false },
            nodes: [{ __typename: 'ProjectV2ItemFieldFutureValue' }, {}],
          },
        }),
      ) as never,
    )
    expect((await fetchItemValues(['PVTI_1']))[0].values).toEqual({})
  })

  it('sends a hundred ids per request, one request after another, and keeps the order', async () => {
    let inFlight = 0
    let overlap = false
    vi.mocked(request).mockImplementation((async (_q: string, vars: { ids: string[] }) => {
      inFlight++
      overlap ||= inFlight > 1
      await Promise.resolve()
      inFlight--
      return response(...vars.ids.map((id) => node(Number(id.slice(5))))) as never
    }) as never)
    const rows = await fetchItemValues(ids(250))
    const sizes = vi.mocked(request).mock.calls.map((c) => (c[1] as { ids: string[] }).ids.length)
    expect(sizes).toEqual([100, 100, 50])
    expect(overlap).toBe(false)
    expect(rows.map((r) => r.id)).toEqual(ids(250))
    expect(vi.mocked(request).mock.calls[0][0]).toBe(ITEM_VALUES)
  })

  it('refuses a null node, so an item that vanished never becomes a short file', async () => {
    vi.mocked(request).mockResolvedValueOnce(response(node(1), null) as never)
    await expect(fetchItemValues(['PVTI_1', 'PVTI_2'])).rejects.toThrow(/PVTI_2/)
  })

  it('refuses a node that is not the item that was asked for', async () => {
    vi.mocked(request).mockResolvedValueOnce(response({ __typename: 'Issue', id: 'I_1' }) as never)
    await expect(fetchItemValues(['PVTI_1'])).rejects.toThrow(/PVTI_1/)
  })

  it('refuses when any connection reports another page', async () => {
    const more = { pageInfo: { hasNextPage: true }, nodes: [] }
    const cases = [
      node(1, { fieldValues: more }),
      node(1, { content: { ...node(1).content, assignees: { ...more, nodes: [] } } }),
      node(1, { content: { ...node(1).content, labels: { ...more, nodes: [] } } }),
      node(1, {
        fieldValues: {
          pageInfo: { hasNextPage: false },
          nodes: [
            {
              __typename: 'ProjectV2ItemFieldReviewerValue',
              reviewers: { ...more, nodes: [] },
              ...idField('F'),
            },
          ],
        },
      }),
    ]
    for (const bad of cases) {
      vi.mocked(request).mockResolvedValueOnce(response(bad) as never)
      await expect(fetchItemValues(['PVTI_1'])).rejects.toThrow(/more than/i)
    }
  })

  it('returns nothing at all when a later chunk fails', async () => {
    vi.mocked(request)
      .mockResolvedValueOnce(response(...ids(100).map((_, i) => node(i + 1))) as never)
      .mockRejectedValueOnce(new Error('boom'))
    await expect(fetchItemValues(ids(150))).rejects.toThrow('boom')
  })

  it('reads nothing for no ids', async () => {
    expect(await fetchItemValues([])).toEqual([])
    expect(request).not.toHaveBeenCalled()
  })
})

describe('fetchProject fieldsTruncated', () => {
  const project = (fields: Record<string, unknown>) => ({
    user: {
      projectV2: {
        id: 'P1',
        fields: { nodes: [], ...fields },
        items: { pageInfo: { hasNextPage: false, endCursor: null }, nodes: [] },
      },
    },
  })

  it('is true when the project has more fields than one page holds', async () => {
    vi.mocked(request).mockResolvedValueOnce(project({ pageInfo: { hasNextPage: true } }) as never)
    expect((await fetchProject('me', 1, false)).fieldsTruncated).toBe(true)
  })

  it('is false when the page says it is the last, and when the page flag is absent', async () => {
    vi.mocked(request).mockResolvedValueOnce(project({ pageInfo: { hasNextPage: false } }) as never)
    expect((await fetchProject('me', 1, false)).fieldsTruncated).toBe(false)
    vi.mocked(request).mockResolvedValueOnce(project({}) as never)
    expect((await fetchProject('me', 1, false)).fieldsTruncated).toBe(false)
  })
})
