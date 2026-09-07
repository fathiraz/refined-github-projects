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

test('drops draft items that carry no content', async () => {
  vi.mocked(request).mockResolvedValueOnce(page(null, [issue(1), { id: 'I9', content: null }]) as never)
  const res = await fetchProject('me', 1, false)
  expect(res.items.map((i) => i.itemId)).toEqual(['I1'])
})
