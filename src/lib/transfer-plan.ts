import { type ProjectItem, TRANSFER_ISSUE, type TransferRepo } from '@/lib/github'
import { itemKey } from '@/lib/project-table-dom'
import type { Current, Reviewed } from '@/lib/review-snapshot'
import type { QueueRun, WriteTask } from '@/lib/write-queue'

/** The card reads "Transfer · N items" and "Transferring …". Exclusive: starting it
 *  again while it is live would send the same issues a second time. */
export const TRANSFER_RUN: QueueRun = { title: 'Transfer', verb: 'Transferring', exclusive: true }

export const MAX_RECENT = 5

export type SkipReason =
  'pull-request' | 'cross-owner' | 'same-repo' | 'no-access' | 'private-to-public' | 'unresolved'

export const SKIP_LABEL: Record<SkipReason, string> = {
  'pull-request': 'Pull request (GitHub only transfers issues)',
  'cross-owner': 'Belongs to a different account (GitHub transfers within one account)',
  'same-repo': 'Already in the destination repository',
  'no-access': 'You need moderate access to the repository the issue is in',
  'private-to-public': 'A private repository issue cannot go to a public repository',
  unresolved: 'Could not resolve item details',
}

export interface Skipped {
  key: string
  /** The item's title, or its key when it matched no loaded item. */
  title: string
  reason: SkipReason
}

/** The account of `owner/name`. GitHub logins are not case sensitive. */
const ownerOf = (nameWithOwner: string) => nameWithOwner.split('/')[0].toLowerCase()

/** GitHub asks for "at least moderate access" to move an issue, and its roles table
 *  gives Read and Triage a no. A role GitHub did not report is left to GitHub. */
const BELOW_MODERATE = new Set(['READ', 'TRIAGE'])
const lacksModerate = (repo: TransferRepo) =>
  repo.viewerPermission !== null && BELOW_MODERATE.has(repo.viewerPermission)

/** Every selected key ends up either in `tasks` or in `skipped`, so the step can
 *  say N, E and why. Both come out in board order, with keys that matched no
 *  loaded item last. `repos` is the account's repository list: it tells the rules
 *  GitHub applies to the source repository (moderate access, private to public). An
 *  issue whose repository is not in it, because the read stopped at its cap, is left
 *  eligible and GitHub decides. */
export function planTransfer(
  selectedKeys: readonly string[],
  items: readonly ProjectItem[],
  target: Pick<TransferRepo, 'id' | 'nameWithOwner' | 'isPrivate'>,
  repos: readonly TransferRepo[] = [],
): { tasks: WriteTask[]; skipped: Skipped[] } {
  const wanted = new Set(selectedKeys)
  const found = new Set<string>()
  const sources = new Map(repos.map((r) => [r.id, r]))
  const tasks: WriteTask[] = []
  const skipped: Skipped[] = []

  for (const item of items) {
    const key = itemKey(item)
    if (!wanted.has(key)) continue
    found.add(key)
    const skip = (reason: SkipReason) => skipped.push({ key, title: item.title, reason })
    const source = sources.get(item.repoId)
    if (item.typename === 'PullRequest') skip('pull-request')
    else if (ownerOf(item.repo) !== ownerOf(target.nameWithOwner)) skip('cross-owner')
    else if (item.repoId === target.id) skip('same-repo')
    else if (source && lacksModerate(source)) skip('no-access')
    else if (source?.isPrivate && !target.isPrivate) skip('private-to-public')
    else {
      tasks.push({
        query: TRANSFER_ISSUE,
        variables: { id: item.contentId, repo: target.id },
        label: item.title,
      })
    }
  }
  for (const key of selectedKeys) {
    if (!found.has(key)) skipped.push({ key, title: key, reason: 'unresolved' })
  }
  return { tasks, skipped }
}

const selectedIssues = (items: readonly ProjectItem[], selected: ReadonlySet<string>) =>
  items.filter((i) => i.typename === 'Issue' && selected.has(itemKey(i)))

/** GitHub moves an issue inside one account, so the picker lists the account of
 *  the first selected issue. Null when no issue is selected. */
export function transferOwner(
  items: readonly ProjectItem[],
  selected: ReadonlySet<string>,
): string | null {
  const first = selectedIssues(items, selected)[0]
  return first ? ownerOf(first.repo) : null
}

/** Selected issues that belong to some other account than `owner`. */
export function foreignIssues(
  items: readonly ProjectItem[],
  selected: ReadonlySet<string>,
  owner: string,
): number {
  return selectedIssues(items, selected).filter((i) => ownerOf(i.repo) !== owner.toLowerCase())
    .length
}

/** Why a repository cannot be chosen as the destination. */
export function disabledReason(repo: TransferRepo): string | null {
  if (repo.isArchived) return 'Archived'
  if (!repo.hasIssuesEnabled) return 'Issues disabled'
  return lacksModerate(repo) ? 'Needs moderate access' : null
}

/** The picker's rows. While the box is empty the recent destinations come first,
 *  newest first; once the user types it is a plain filter. */
export function repoOptions(
  repos: readonly TransferRepo[],
  query: string,
  recents: readonly string[],
): TransferRepo[] {
  const q = query.trim().toLowerCase()
  // Every row shares the account, so a bare term matches the repository name; a
  // term with a slash matches the full name.
  const text = (r: TransferRepo) =>
    q.includes('/') ? r.nameWithOwner : r.nameWithOwner.split('/')[1]
  if (q) return repos.filter((r) => text(r).toLowerCase().includes(q))
  const byId = new Map(repos.map((r) => [r.id, r]))
  return [
    ...recents.flatMap((id) => byId.get(id) ?? []),
    ...repos.filter((r) => !recents.includes(r.id)),
  ]
}

export function pushRecent(recents: readonly string[], id: string): string[] {
  return [id, ...recents.filter((r) => r !== id)].slice(0, MAX_RECENT)
}

/** What the confirm step showed for one destination, frozen when it was picked.
 *  Confirm sends `tasks` and nothing else. */
export interface TransferSnapshot extends Reviewed {
  target: TransferRepo
  tasks: WriteTask[]
  skipped: Skipped[]
}

export function snapshotTransfer(
  input: Current & {
    items: readonly ProjectItem[]
    target: TransferRepo
    repos: readonly TransferRepo[]
  },
): TransferSnapshot {
  const keys = [...input.selected]
  return {
    projectId: input.projectId,
    keys,
    target: input.target,
    ...planTransfer(keys, input.items, input.target, input.repos),
  }
}
