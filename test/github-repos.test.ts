import { beforeEach, describe, expect, it, vi } from 'vitest'
import { OWNER_REPOS, REPO_PAGE_CAP, fetchOwnerRepos } from '@/lib/github'
import { request } from '@/lib/query-client'

vi.mock('@/lib/query-client', () => ({ request: vi.fn() }))

const node = (n: number) => ({
  id: `R_${n}`,
  nameWithOwner: `example-org/repo-${n}`,
  isPrivate: n % 2 === 0,
  isArchived: false,
  hasIssuesEnabled: true,
  viewerPermission: 'WRITE',
})
const page = (cursor: string | null, nodes: unknown[]) => ({
  repositoryOwner: {
    repositories: { pageInfo: { hasNextPage: cursor !== null, endCursor: cursor }, nodes },
  },
})

beforeEach(() => vi.mocked(request).mockReset())

describe('the owner repository query', () => {
  it('reads one account, most recently pushed first, with what the picker needs', () => {
    expect(OWNER_REPOS).toContain('repositoryOwner(login: $owner)')
    expect(OWNER_REPOS).toContain('field: PUSHED_AT, direction: DESC')
    for (const field of [
      'id',
      'nameWithOwner',
      'isPrivate',
      'isArchived',
      'hasIssuesEnabled',
      'viewerPermission',
    ]) {
      expect(OWNER_REPOS).toContain(field)
    }
  })

  it('lists only what the account owns, not repositories it collaborates on', () => {
    expect(OWNER_REPOS).toContain('ownerAffiliations: [OWNER]')
  })

  it('asks for a hundred repositories a page, the most GitHub allows', () => {
    expect(OWNER_REPOS).toContain('first: 100')
  })
})

describe('fetchOwnerRepos', () => {
  it('follows every page and keeps the order', async () => {
    vi.mocked(request)
      .mockResolvedValueOnce(page('c1', [node(1), node(2)]) as never)
      .mockResolvedValueOnce(page(null, [node(3)]) as never)
    const res = await fetchOwnerRepos('example-org')
    expect(res.repos.map((r) => r.id)).toEqual(['R_1', 'R_2', 'R_3'])
    expect(res.truncated).toBe(false)
    expect(vi.mocked(request).mock.calls[0]).toEqual([
      OWNER_REPOS,
      { owner: 'example-org', after: null },
    ])
    expect(vi.mocked(request).mock.calls[1][1]).toEqual({ owner: 'example-org', after: 'c1' })
  })

  it('stops at the page cap and says it did', async () => {
    vi.mocked(request).mockImplementation(async () => page('more', [node(1)]) as never)
    const res = await fetchOwnerRepos('example-org')
    expect(vi.mocked(request)).toHaveBeenCalledTimes(REPO_PAGE_CAP)
    expect(res.truncated).toBe(true)
    expect(res.repos).toHaveLength(REPO_PAGE_CAP)
  })

  it('returns nothing, not an error, for an account that does not exist', async () => {
    vi.mocked(request).mockResolvedValueOnce({ repositoryOwner: null } as never)
    expect(await fetchOwnerRepos('nobody')).toEqual({ repos: [], truncated: false })
  })

  it('lets a failed request through so the picker can show it', async () => {
    vi.mocked(request).mockRejectedValueOnce(new Error('boom'))
    await expect(fetchOwnerRepos('example-org')).rejects.toThrow('boom')
  })
})
