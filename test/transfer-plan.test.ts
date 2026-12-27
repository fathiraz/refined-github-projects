import { describe, expect, it } from 'vitest'
import { type ProjectItem, TRANSFER_ISSUE, type TransferRepo } from '@/lib/github'
import { itemKey } from '@/lib/project-table-dom'
import { snapshotStale } from '@/lib/review-snapshot'
import {
  MAX_RECENT,
  SKIP_LABEL,
  TRANSFER_RUN,
  disabledReason,
  foreignIssues,
  planTransfer,
  pushRecent,
  repoOptions,
  snapshotTransfer,
  transferOwner,
} from '@/lib/transfer-plan'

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
const keys = (list: readonly ProjectItem[]) => [...list.map(itemKey)]
const repo = (name: string, patch: Partial<TransferRepo> = {}): TransferRepo => ({
  id: `R_${name}`,
  nameWithOwner: `example-org/${name}`,
  isPrivate: false,
  isArchived: false,
  hasIssuesEnabled: true,
  viewerPermission: 'WRITE',
  ...patch,
})
const TARGET = { id: 'R_b', nameWithOwner: 'example-org/repo-b', isPrivate: false }

describe('the transfer mutation', () => {
  it('transfers one issue to one repository by node id', () => {
    expect(TRANSFER_ISSUE.replace(/\s+/g, ' ').trim()).toBe(
      'mutation RgpTransferIssue($id: ID!, $repo: ID!) { transferIssue(input: { issueId: $id, repositoryId: $repo }) { issue { id } } }',
    )
  })

  it('names its queue run so the card reads Transfer and Transferring, and takes no second start', () => {
    expect(TRANSFER_RUN).toEqual({ title: 'Transfer', verb: 'Transferring', exclusive: true })
  })
})

describe('planTransfer', () => {
  it('sends the issue id and the destination id, one write per issue', () => {
    const all = [item(1), item(2)]
    const { tasks, skipped } = planTransfer(keys(all), all, TARGET)
    expect(skipped).toEqual([])
    expect(tasks.map((t) => t.variables)).toEqual([
      { id: 'CONTENT_1', repo: 'R_b' },
      { id: 'CONTENT_2', repo: 'R_b' },
    ])
    expect(tasks.every((t) => t.query === TRANSFER_ISSUE)).toBe(true)
    expect(tasks.map((t) => t.label)).toEqual(['Example task 1', 'Example task 2'])
  })

  it('sends only the eligible items and leaves the rest where they are', () => {
    const all = [item(1), item(2, { typename: 'PullRequest' }), item(3, { repoId: 'R_b' })]
    const { tasks, skipped } = planTransfer(keys(all), all, TARGET)
    expect(tasks.map((t) => t.label)).toEqual(['Example task 1'])
    expect(skipped.map((s) => s.reason)).toEqual(['pull-request', 'same-repo'])
  })

  it('skips a selected key that matches no loaded item, and says why', () => {
    const all = [item(1), item(2, { typename: 'PullRequest' })]
    const selected = [...keys(all), 'example-org/repo-z#99']
    const { tasks, skipped } = planTransfer(selected, all, TARGET)
    expect(tasks.length + skipped.length).toBe(selected.length)
    expect(skipped.at(-1)).toEqual({
      key: 'example-org/repo-z#99',
      title: 'example-org/repo-z#99',
      reason: 'unresolved',
    })
    expect(SKIP_LABEL.unresolved).toBe('Could not resolve item details')
  })

  it('skips a pull request and says why, even one that sits in the destination', () => {
    const all = [
      item(1, { typename: 'PullRequest', repoId: 'R_b' }),
      item(2, { typename: 'PullRequest' }),
    ]
    const { tasks, skipped } = planTransfer(keys(all), all, TARGET)
    expect(tasks).toEqual([])
    expect(skipped.map((s) => s.reason)).toEqual(['pull-request', 'pull-request'])
    expect(SKIP_LABEL['pull-request']).toBe('Pull request (GitHub only transfers issues)')
  })

  it('skips an item already in the destination, by repository id, and says why', () => {
    const renamed = item(1, { repo: 'example-org/old-name', repoId: 'R_b' })
    const { tasks, skipped } = planTransfer(keys([renamed]), [renamed], TARGET)
    expect(tasks).toEqual([])
    expect(skipped.map((s) => s.reason)).toEqual(['same-repo'])
    expect(SKIP_LABEL['same-repo']).toBe('Already in the destination repository')
  })

  it('skips issues that belong to another account, whatever the case', () => {
    const own = item(1)
    const other = item(2, { repo: 'other-org/repo-x', repoId: 'R_x' })
    const shouty = item(3, { repo: 'EXAMPLE-ORG/repo-c', repoId: 'R_c' })
    const { tasks, skipped } = planTransfer(
      keys([own, other, shouty]),
      [own, other, shouty],
      TARGET,
    )
    expect(tasks.map((t) => t.label)).toEqual(['Example task 1', 'Example task 3'])
    expect(skipped.map((s) => s.reason)).toEqual(['cross-owner'])
  })

  it('skips an issue whose own repository needs more access than the viewer has, and says why', () => {
    const sources = [
      repo('read', { viewerPermission: 'READ' }),
      repo('triage', { viewerPermission: 'TRIAGE' }),
      repo('moderate', { viewerPermission: 'MODERATE' }),
      repo('write', { viewerPermission: 'WRITE' }),
      repo('unknown', { viewerPermission: null }),
    ]
    const all = sources.map((s, i) => item(i + 1, { repo: s.nameWithOwner, repoId: s.id }))
    const { tasks, skipped } = planTransfer(keys(all), all, TARGET, sources)
    expect(skipped.map((s) => [s.title, s.reason])).toEqual([
      ['Example task 1', 'no-access'],
      ['Example task 2', 'no-access'],
    ])
    expect(tasks.map((t) => t.label)).toEqual([
      'Example task 3',
      'Example task 4',
      'Example task 5',
    ])
  })

  it('skips a private repository issue bound for a public repository, and says why', () => {
    const secret = repo('secret', { isPrivate: true })
    const open = repo('open')
    const all = [
      item(1, { repo: secret.nameWithOwner, repoId: secret.id }),
      item(2, { repo: open.nameWithOwner, repoId: open.id }),
    ]
    const toPublic = planTransfer(keys(all), all, TARGET, [secret, open])
    expect(toPublic.skipped).toEqual([
      { key: itemKey(all[0]), title: 'Example task 1', reason: 'private-to-public' },
    ])
    expect(toPublic.tasks.map((t) => t.label)).toEqual(['Example task 2'])
    const toPrivate = planTransfer(keys(all), all, { ...TARGET, isPrivate: true }, [secret, open])
    expect(toPrivate.skipped).toEqual([])
    expect(toPrivate.tasks).toHaveLength(2)
  })

  it('leaves an issue eligible when its repository is not in the list, because the read stopped short', () => {
    const lost = item(1, { repoId: 'R_unlisted' })
    const others = [repo('other', { isPrivate: true, viewerPermission: 'READ' })]
    const { tasks, skipped } = planTransfer(keys([lost]), [lost], TARGET, others)
    expect(skipped).toEqual([])
    expect(tasks).toHaveLength(1)
  })

  it('names the first rule an item breaks, in a fixed order', () => {
    const secret = repo('secret', { isPrivate: true, viewerPermission: 'READ' })
    const destination = { ...repo('b', { viewerPermission: 'READ' }), id: 'R_b' }
    const all = [
      item(1, { typename: 'PullRequest', repo: secret.nameWithOwner, repoId: secret.id }),
      item(2, { repo: 'other-org/repo-x', repoId: secret.id }),
      item(3, { repo: secret.nameWithOwner, repoId: 'R_b' }),
      item(4, { repo: secret.nameWithOwner, repoId: secret.id }),
    ]
    const { skipped } = planTransfer(keys(all), all, TARGET, [secret, destination])
    expect(skipped.map((s) => s.reason)).toEqual([
      'pull-request',
      'cross-owner',
      'same-repo',
      'no-access',
    ])
  })

  it('moves only the selected one of two repositories that share a number', () => {
    const a = item(12, { repo: 'example-org/repo-a', contentId: 'CONTENT_a' })
    const c = item(12, { repo: 'example-org/repo-c', repoId: 'R_c', contentId: 'CONTENT_c' })
    const { tasks } = planTransfer([itemKey(c)], [a, c], TARGET)
    expect(tasks.map((t) => t.variables)).toEqual([{ id: 'CONTENT_c', repo: 'R_b' }])
  })

  it('runs in board order, not selection order', () => {
    const all = [item(1), item(2), item(3)]
    const { tasks } = planTransfer([itemKey(all[2]), itemKey(all[0])], all, TARGET)
    expect(tasks.map((t) => t.label)).toEqual(['Example task 1', 'Example task 3'])
  })

  it('words every reason so the list can say why', () => {
    expect(SKIP_LABEL['pull-request']).toBe('Pull request (GitHub only transfers issues)')
    expect(SKIP_LABEL['same-repo']).toBe('Already in the destination repository')
    expect(SKIP_LABEL.unresolved).toBe('Could not resolve item details')
    expect(SKIP_LABEL['cross-owner']).toMatch(/different account/)
    expect(SKIP_LABEL['no-access']).toBe(
      'You need moderate access to the repository the issue is in',
    )
    expect(SKIP_LABEL['private-to-public']).toBe(
      'A private repository issue cannot go to a public repository',
    )
  })
})

describe('whose repositories to offer', () => {
  it('uses the account of the first selected issue in board order', () => {
    const a = item(1, { repo: 'one-org/repo-a' })
    const b = item(2, { repo: 'two-org/repo-b' })
    expect(transferOwner([a, b], new Set(keys([b, a])))).toBe('one-org')
  })

  it('names the account in lower case, as GitHub does not tell logins apart by case', () => {
    const a = item(1, { repo: 'Example-Org/repo-a' })
    expect(transferOwner([a], new Set(keys([a])))).toBe('example-org')
  })

  it('skips pull requests and offers nothing when no issue is selected', () => {
    const pr = item(1, { typename: 'PullRequest', repo: 'one-org/repo-a' })
    const issue = item(2, { repo: 'two-org/repo-b' })
    expect(transferOwner([pr, issue], new Set(keys([pr, issue])))).toBe('two-org')
    expect(transferOwner([pr], new Set(keys([pr])))).toBeNull()
    expect(transferOwner([], new Set(['example-org/repo-z#99']))).toBeNull()
  })

  it('counts the selected issues that belong to some other account', () => {
    const own = item(1)
    const other = item(2, { repo: 'other-org/repo-x' })
    const shouty = item(3, { repo: 'EXAMPLE-ORG/repo-c' })
    const pr = item(4, { typename: 'PullRequest', repo: 'third-org/repo-y' })
    const all = [own, other, shouty, pr]
    expect(foreignIssues(all, new Set(keys(all)), 'example-org')).toBe(1)
  })
})

describe('the repository picker', () => {
  const repos = [repo('alpha'), repo('beta'), repo('gamma'), repo('delta')]

  it('lists every repository, in order, when nothing is typed', () => {
    expect(repoOptions(repos, '', []).map((r) => r.id)).toEqual([
      'R_alpha',
      'R_beta',
      'R_gamma',
      'R_delta',
    ])
  })

  it('filters by any part of the name, whatever the case', () => {
    expect(repoOptions(repos, 'AM', []).map((r) => r.id)).toEqual(['R_gamma'])
    expect(repoOptions(repos, 'example-org/de', []).map((r) => r.id)).toEqual(['R_delta'])
    expect(repoOptions(repos, 'nope', [])).toEqual([])
  })

  it('finds a repository whatever the case of its name', () => {
    const mixed = [repo('MixedCase'), repo('other')]
    expect(repoOptions(mixed, 'mixedcase', []).map((r) => r.id)).toEqual(['R_MixedCase'])
    expect(repoOptions(mixed, 'MIXEDCASE', []).map((r) => r.id)).toEqual(['R_MixedCase'])
  })

  it('does not pin recents once the user types, and ignores recents that are gone', () => {
    expect(repoOptions(repos, 'a', ['R_gamma']).map((r) => r.id)).toEqual([
      'R_alpha',
      'R_beta',
      'R_gamma',
      'R_delta',
    ])
    expect(repoOptions(repos, '', ['R_missing']).map((r) => r.id)).toHaveLength(4)
  })

  it('keeps five recent destinations, newest first and each once, and pins them while the box is empty', () => {
    expect(MAX_RECENT).toBe(5)
    let recents: string[] = []
    for (const id of ['a', 'b', 'c', 'd', 'e', 'f', 'c']) recents = pushRecent(recents, 'R_' + id)
    expect(recents).toEqual(['R_c', 'R_f', 'R_e', 'R_d', 'R_b'])
    const all = ['a', 'b', 'c', 'd', 'e', 'f'].map((n) => repo(n))
    expect(repoOptions(all, '', recents).map((r) => r.id)).toEqual([
      'R_c',
      'R_f',
      'R_e',
      'R_d',
      'R_b',
      'R_a',
    ])
  })

  it('marks archived and issues-disabled repositories as not choosable', () => {
    expect(disabledReason(repo('ok'))).toBeNull()
    expect(disabledReason(repo('old', { isArchived: true }))).toBe('Archived')
    expect(disabledReason(repo('quiet', { hasIssuesEnabled: false }))).toBe('Issues disabled')
    expect(disabledReason(repo('both', { isArchived: true, hasIssuesEnabled: false }))).toBe(
      'Archived',
    )
  })

  it('marks a repository below moderate access as not choosable, and nothing else', () => {
    // GitHub: "at least moderate access"; its roles table gives Read and Triage a no.
    for (const role of ['READ', 'TRIAGE']) {
      expect(disabledReason(repo('low', { viewerPermission: role }))).toBe('Needs moderate access')
    }
    for (const role of ['MODERATE', 'TRIAGE_PLUS', 'WRITE', 'MAINTAIN', 'ADMIN', null]) {
      expect(disabledReason(repo('open', { viewerPermission: role }))).toBeNull()
    }
    expect(disabledReason(repo('old', { isArchived: true, viewerPermission: 'READ' }))).toBe(
      'Archived',
    )
  })
})

describe('snapshotTransfer', () => {
  const all = [item(1), item(2, { typename: 'PullRequest' }), item(3)]
  const open = () =>
    snapshotTransfer({
      projectId: 'PVT_1',
      items: all,
      selected: new Set(keys(all)),
      target: { ...repo('repo-b'), id: 'R_b' },
      repos: [],
    })

  it('freezes the destination, the writes and what was skipped', () => {
    const snap = open()
    expect(snap.target.id).toBe('R_b')
    expect(snap.tasks.map((t) => t.label)).toEqual(['Example task 1', 'Example task 3'])
    expect(snap.skipped.map((s) => s.reason)).toEqual(['pull-request'])
    expect(snap.keys).toEqual(keys(all))
  })

  it('applies the source repository rules it was given, and freezes the outcome', () => {
    const secret = repo('secret', { isPrivate: true })
    const mine = item(1, { repo: secret.nameWithOwner, repoId: secret.id })
    const snap = snapshotTransfer({
      projectId: 'PVT_1',
      items: [mine],
      selected: new Set(keys([mine])),
      target: repo('repo-b'),
      repos: [secret],
    })
    expect(snap.tasks).toEqual([])
    expect(snap.skipped.map((s) => s.reason)).toEqual(['private-to-public'])
  })

  it('goes stale the way delete does: another item, another project', () => {
    const snap = open()
    expect(snapshotStale(snap, { projectId: 'PVT_1', selected: new Set(keys(all)) })).toBe(false)
    expect(
      snapshotStale(snap, {
        projectId: 'PVT_1',
        selected: new Set([...keys(all.slice(0, 2)), 'x#1']),
      }),
    ).toBe(true)
    expect(snapshotStale(snap, { projectId: 'PVT_2', selected: new Set(keys(all)) })).toBe(true)
  })
})
