import { expect, test, vi, beforeEach } from 'vitest'
import { fetchProject } from '@/lib/github'
import { request } from '@/lib/query-client'

vi.mock('@/lib/query-client', () => ({ request: vi.fn() }))

function page(cursor: string | null, nodes: unknown[]) {
  return {
    user: {
      projectV2: {
        id: 'P1',
        fields: { nodes: [{ id: 'F1', name: 'Status', dataType: 'SINGLE_SELECT', options: [] }] },
        items: { pageInfo: { hasNextPage: cursor !== null, endCursor: cursor }, nodes },
      },
    },
  }
}

const issue = (n: number) => ({
  id: `I${n}`,
  content: {
    __typename: 'Issue',
    id: `GID${n}`,
    number: n,
    title: `t${n}`,
    repository: { id: 'R_1', nameWithOwner: 'fathiraz/nistip' },
  },
})

beforeEach(() => vi.mocked(request).mockReset())

test('follows every items page and keeps board order', async () => {
  vi.mocked(request)
    .mockResolvedValueOnce(page('c1', [issue(1), issue(2)]) as never)
    .mockResolvedValueOnce(page(null, [issue(3)]) as never)

  const res = await fetchProject('me', 1, false)

  expect(vi.mocked(request)).toHaveBeenCalledTimes(2)
  expect(vi.mocked(request).mock.calls[1][1]).toMatchObject({ cursor: 'c1' })
  expect(res.items.map((i) => i.number)).toEqual([1, 2, 3])
  expect(res.items[0]).toMatchObject({
    itemId: 'I1',
    contentId: 'GID1',
    title: 't1',
    typename: 'Issue',
    repo: 'fathiraz/nistip',
    repoId: 'R_1',
  })
  expect(res.fields).toHaveLength(1)
})

// Mark names how many selected issues are open and closed. The row icon cannot say: GitHub
// draws it from the item's Status ("Todo issue"), so the state has to come with the project.
test('reads each item state with the project, for an issue and for a pull request', async () => {
  const merged = {
    id: 'I9',
    content: { ...issue(9).content, __typename: 'PullRequest', state: 'MERGED' },
  }
  vi.mocked(request).mockResolvedValueOnce(
    page(null, [
      { ...issue(1), content: { ...issue(1).content, state: 'CLOSED' } },
      merged,
    ]) as never,
  )

  const res = await fetchProject('me', 1, false)

  expect(res.items.map((i) => i.state)).toEqual(['CLOSED', 'MERGED'])
  const query = vi.mocked(request).mock.calls[0][0] as string
  expect(query).toMatch(/\.\.\. on Issue \{[^}]*\bstate\b/)
  expect(query).toMatch(/\.\.\. on PullRequest \{[^}]*\bstate\b/)
})

// Pages come in board order, which someone else can change between two requests, so an
// item can arrive on both. A write per entry would send it twice.
test('keeps an item once when a shifting page returns it on two pages', async () => {
  vi.mocked(request)
    .mockResolvedValueOnce(page('c1', [issue(1), issue(2)]) as never)
    .mockResolvedValueOnce(page(null, [issue(2), issue(3)]) as never)
  const res = await fetchProject('me', 1, false)
  expect(res.items.map((i) => i.itemId)).toEqual(['I1', 'I2', 'I3'])
})

test('drops redacted items (content null)', async () => {
  vi.mocked(request).mockResolvedValueOnce(page(null, [issue(1), { id: 'I9', content: null }]) as never)
  const res = await fetchProject('me', 1, false)
  expect(res.items.map((i) => i.itemId)).toEqual(['I1'])
})

// GraphQL gives a draft issue `content: { __typename: 'DraftIssue' }` and none of the
// Issue/PullRequest fields, so reading its repository used to throw and take the
// whole board down with it.
test('skips a draft issue without throwing, and keeps the items around it in order', async () => {
  vi.mocked(request).mockResolvedValueOnce(
    page(null, [
      issue(1),
      { id: 'D1', content: { __typename: 'DraftIssue' } },
      issue(2),
    ]) as never,
  )
  const res = await fetchProject('me', 1, false)
  expect(res.items.map((i) => i.itemId)).toEqual(['I1', 'I2'])
})

test('skips content of a type it does not know', async () => {
  vi.mocked(request).mockResolvedValueOnce(
    page(null, [issue(1), { id: 'X1', content: { __typename: 'SomethingNew' } }]) as never,
  )
  const res = await fetchProject('me', 1, false)
  expect(res.items.map((i) => i.itemId)).toEqual(['I1'])
})
