import { request } from '@/lib/query-client'

const FIELDS = `
  id
  fields(first: 50) {
    pageInfo { hasNextPage }
    nodes {
      ... on ProjectV2FieldCommon { id name dataType }
      ... on ProjectV2SingleSelectField { options { id name color } }
      ... on ProjectV2IterationField {
        configuration { iterations { id title startDate duration } }
      }
    }
  }
  items(first: 100, after: $cursor) {
    pageInfo { hasNextPage endCursor }
    nodes {
      id
      content {
        __typename
        ... on Issue { id number title state repository { id nameWithOwner } }
        ... on PullRequest { id number title state repository { id nameWithOwner } }
      }
    }
  }`

export const USER_PROJECT_FIELDS = `
  query RgpUserProjectFields($login: String!, $number: Int!, $cursor: String) {
    user(login: $login) { projectV2(number: $number) { ${FIELDS} } }
  }`

export const ORG_PROJECT_FIELDS = `
  query RgpOrgProjectFields($login: String!, $number: Int!, $cursor: String) {
    organization(login: $login) { projectV2(number: $number) { ${FIELDS} } }
  }`

/** Everything the CSV needs, 100 items a request. Every connection asks for
 *  `hasNextPage` because a page that is not the last is a cell that would be
 *  silently cut. Assignees and labels hang off the content, not the item's
 *  field values, so they come through `Assignable` and `Labelable`. */
export const ITEM_VALUES = `
  query RgpItemValues($ids: [ID!]!) {
    nodes(ids: $ids) {
      __typename
      ... on ProjectV2Item {
        id
        content {
          __typename
          ... on Issue {
            title createdAt updatedAt closedAt
            issueType { name }
            parent { title }
            subIssuesSummary { total completed }
            repository { nameWithOwner }
          }
          ... on PullRequest {
            title createdAt updatedAt closedAt
            repository { nameWithOwner }
          }
          ... on Assignable {
            assignees(first: 20) { pageInfo { hasNextPage } nodes { login } }
          }
          ... on Labelable {
            labels(first: 100) { pageInfo { hasNextPage } nodes { name } }
          }
        }
        fieldValues(first: 50) {
          pageInfo { hasNextPage }
          nodes {
            __typename
            ... on ProjectV2ItemFieldTextValue {
              text field { ... on ProjectV2FieldCommon { id } }
            }
            ... on ProjectV2ItemFieldNumberValue {
              number field { ... on ProjectV2FieldCommon { id } }
            }
            ... on ProjectV2ItemFieldDateValue {
              date field { ... on ProjectV2FieldCommon { id } }
            }
            ... on ProjectV2ItemFieldSingleSelectValue {
              name field { ... on ProjectV2FieldCommon { id } }
            }
            ... on ProjectV2ItemFieldIterationValue {
              title field { ... on ProjectV2FieldCommon { id } }
            }
            ... on ProjectV2ItemFieldMilestoneValue {
              milestone { title } field { ... on ProjectV2FieldCommon { id } }
            }
            ... on ProjectV2ItemFieldPullRequestValue {
              pullRequests(first: 20) { pageInfo { hasNextPage } nodes { number } }
              field { ... on ProjectV2FieldCommon { id } }
            }
            ... on ProjectV2ItemFieldReviewerValue {
              reviewers(first: 20) {
                pageInfo { hasNextPage }
                nodes {
                  ... on User { login }
                  ... on Team { name }
                  ... on EnterpriseTeam { name }
                  ... on Mannequin { login }
                  ... on Bot { login }
                }
              }
              field { ... on ProjectV2FieldCommon { id } }
            }
            ... on ProjectV2ItemFieldMultiSelectValue {
              options { name } field { ... on ProjectV2FieldCommon { id } }
            }
            ... on ProjectV2ItemIssueFieldValue {
              field { ... on ProjectV2FieldCommon { id } }
              issueFieldValue {
                __typename
                ... on IssueFieldTextValue { textValue: value }
                ... on IssueFieldDateValue { dateValue: value }
                ... on IssueFieldNumberValue { numberValue: value }
                ... on IssueFieldSingleSelectValue { name }
                ... on IssueFieldMultiSelectValue { multiValue: value }
              }
            }
          }
        }
      }
    }
  }`

export const UPDATE_ITEM_FIELD = `
  mutation RgpUpdateItemField(
    $project: ID!, $item: ID!, $field: ID!, $value: ProjectV2FieldValue!
  ) {
    updateProjectV2ItemFieldValue(
      input: { projectId: $project, itemId: $item, fieldId: $field, value: $value }
    ) { projectV2Item { id } }
  }`

export const UPDATE_ISSUE_TITLE = `
  mutation RgpUpdateIssueTitle($id: ID!, $title: String!) {
    updateIssue(input: { id: $id, title: $title }) { issue { id } }
  }`

export const UPDATE_PR_TITLE = `
  mutation RgpUpdatePullRequestTitle($id: ID!, $title: String!) {
    updatePullRequest(input: { pullRequestId: $id, title: $title }) { pullRequest { id } }
  }`

export const SET_ISSUE_ASSIGNEES = `
  mutation RgpSetIssueAssignees($id: ID!, $ids: [ID!]!) {
    updateIssue(input: { id: $id, assigneeIds: $ids }) { issue { id } }
  }`

export const SET_PR_ASSIGNEES = `
  mutation RgpSetPullRequestAssignees($id: ID!, $ids: [ID!]!) {
    updatePullRequest(input: { pullRequestId: $id, assigneeIds: $ids }) { pullRequest { id } }
  }`

/** `afterId` omitted or null means "first in the list" — that is how Top of
 *  board is expressed, and why the first op of every run carries null. */
export const UPDATE_ITEM_POSITION = `
  mutation RgpUpdateItemPosition($project: ID!, $item: ID!, $after: ID) {
    updateProjectV2ItemPosition(
      input: { projectId: $project, itemId: $item, afterId: $after }
    ) { clientMutationId }
  }`

/** Removes the item from the project only: the issue or pull request itself stays.
 *  `$item` is the project item id (`ProjectItem.itemId`), never the content id. */
export const DELETE_ITEM = `
  mutation RgpDeleteItem($project: ID!, $item: ID!) {
    deleteProjectV2Item(input: { projectId: $project, itemId: $item }) { deletedItemId }
  }`

/** Moves one issue to another repository. `$id` is the issue's node id (`ProjectItem.contentId`),
 *  `$repo` the destination repository's. */
export const TRANSFER_ISSUE = `
  mutation RgpTransferIssue($id: ID!, $repo: ID!) {
    transferIssue(input: { issueId: $id, repositoryId: $repo }) { issue { id } }
  }`

/** One account's repositories, most recently pushed first. `repositoryOwner` covers
 *  users and organisations alike, and GitHub only transfers inside one account.
 *  `ownerAffiliations: [OWNER]` because the default also lists repositories the
 *  account merely collaborates on, which belong to someone else. */
export const OWNER_REPOS = `
  query RgpOwnerRepos($owner: String!, $after: String) {
    repositoryOwner(login: $owner) {
      repositories(
        first: 100
        after: $after
        ownerAffiliations: [OWNER]
        orderBy: { field: PUSHED_AT, direction: DESC }
      ) {
        pageInfo { hasNextPage endCursor }
        nodes { id nameWithOwner isPrivate isArchived hasIssuesEnabled viewerPermission }
      }
    }
  }`

export const CLOSE_ISSUE = `
  mutation RgpCloseIssue($id: ID!, $reason: IssueClosedStateReason) {
    closeIssue(input: { issueId: $id, stateReason: $reason }) { issue { id } }
  }`

export const REOPEN_ISSUE = `
  mutation RgpReopenIssue($id: ID!) { reopenIssue(input: { issueId: $id }) { issue { id } } }`

export const PIN_ISSUE = `
  mutation RgpPinIssue($id: ID!) { pinIssue(input: { issueId: $id }) { issue { id } } }`

export const UNPIN_ISSUE = `
  mutation RgpUnpinIssue($id: ID!) { unpinIssue(input: { issueId: $id }) { issue { id } } }`

export const LOCK_ISSUE = `
  mutation RgpLockIssue($id: ID!, $reason: LockReason) {
    lockLockable(input: { lockableId: $id, lockReason: $reason }) {
      lockedRecord { ... on Issue { id } }
    }
  }`

export const UNLOCK_ISSUE = `
  mutation RgpUnlockIssue($id: ID!) {
    unlockLockable(input: { lockableId: $id }) {
      unlockedRecord { ... on Issue { id } }
    }
  }`

export const REPO_ASSIGNEES = `
  query RgpRepoAssignees($owner: String!, $name: String!, $q: String!) {
    repository(owner: $owner, name: $name) {
      assignableUsers(first: 20, query: $q) { nodes { id login name avatarUrl(size: 40) } }
    }
  }`

export const REPO_LABELS = `
  query RgpRepoLabels($owner: String!, $name: String!, $q: String!) {
    repository(owner: $owner, name: $name) {
      labels(first: 20, query: $q) { nodes { id name color } }
    }
  }`

export const REPO_ISSUE_TYPES = `
  query RgpRepoIssueTypes($owner: String!, $name: String!) {
    repository(owner: $owner, name: $name) {
      issueTypes(first: 25) { nodes { id name color isEnabled } }
    }
  }`

/** Relationship picker search. Unscoped it would reach all of GitHub, so the caller prefixes
 *  `repo:owner/name` for one repository, else `user:owner` for one owner's repositories. */
export const SEARCH_ISSUES = `
  query RgpSearchIssues($q: String!) {
    search(type: ISSUE, query: $q, first: 20) {
      nodes {
        ... on Issue { id number title repository { nameWithOwner } }
      }
    }
  }`

export const UPDATE_ISSUE_BODY = `
  mutation RgpUpdateIssueBody($id: ID!, $body: String!) {
    updateIssue(input: { id: $id, body: $body }) { issue { id } }
  }`

export const UPDATE_PR_BODY = `
  mutation RgpUpdatePrBody($id: ID!, $body: String!) {
    updatePullRequest(input: { pullRequestId: $id, body: $body }) { pullRequest { id } }
  }`

export const ADD_COMMENT = `
  mutation RgpAddComment($id: ID!, $body: String!) {
    addComment(input: { subjectId: $id, body: $body }) { clientMutationId }
  }`

export const ADD_ASSIGNEES = `
  mutation RgpAddAssignees($id: ID!, $ids: [ID!]!) {
    addAssigneesToAssignable(input: { assignableId: $id, assigneeIds: $ids }) {
      clientMutationId
    }
  }`

export const REMOVE_ASSIGNEES = `
  mutation RgpRemoveAssignees($id: ID!, $ids: [ID!]!) {
    removeAssigneesFromAssignable(input: { assignableId: $id, assigneeIds: $ids }) {
      clientMutationId
    }
  }`

export const ADD_LABELS = `
  mutation RgpAddLabels($id: ID!, $ids: [ID!]!) {
    addLabelsToLabelable(input: { labelableId: $id, labelIds: $ids }) { clientMutationId }
  }`

export const REMOVE_LABELS = `
  mutation RgpRemoveLabels($id: ID!, $ids: [ID!]!) {
    removeLabelsFromLabelable(input: { labelableId: $id, labelIds: $ids }) {
      clientMutationId
    }
  }`

/** Issue type rides on `updateIssue`, same as title and body. */
export const UPDATE_ISSUE_TYPE = `
  mutation RgpUpdateIssueType($id: ID!, $type: ID!) {
    updateIssue(input: { id: $id, issueTypeId: $type }) { issue { id } }
  }`

/** `addBlockedBy(issueId: X, blockingIssueId: Y)` reads "X is blocked by Y".
 *  A *blocking* chip is the same edge from the other end, so it swaps the two
 *  arguments — there is no separate `addBlocking`. */
export const ADD_BLOCKED_BY = `
  mutation RgpAddBlockedBy($id: ID!, $blocker: ID!) {
    addBlockedBy(input: { issueId: $id, blockingIssueId: $blocker }) { issue { id } }
  }`

export const REMOVE_BLOCKED_BY = `
  mutation RgpRemoveBlockedBy($id: ID!, $blocker: ID!) {
    removeBlockedBy(input: { issueId: $id, blockingIssueId: $blocker }) { issue { id } }
  }`

/** `replaceParent` makes this set-or-move rather than fail-if-parented. */
export const ADD_SUB_ISSUE = `
  mutation RgpAddSubIssue($parent: ID!, $child: ID!) {
    addSubIssue(input: { issueId: $parent, subIssueId: $child, replaceParent: true }) {
      issue { id }
    }
  }`

export const REMOVE_SUB_ISSUE = `
  mutation RgpRemoveSubIssue($parent: ID!, $child: ID!) {
    removeSubIssue(input: { issueId: $parent, subIssueId: $child }) { issue { id } }
  }`

export const CREATE_ISSUE = `
  mutation RgpCreateIssue(
    $repo: ID!, $title: String!, $body: String, $assignees: [ID!], $labels: [ID!]
  ) {
    createIssue(input: {
      repositoryId: $repo, title: $title, body: $body,
      assigneeIds: $assignees, labelIds: $labels
    }) { issue { id number } }
  }`

/** The `ProjectV2Item` id for an issue that GitHub's own dialog just created.
 *  `fetchProject` pages items 100 at a time with no by-number filter, so
 *  walking issue → its project items is one round trip instead of many, and
 *  it stays correct however far down the board the new row landed. */
export const ISSUE_PROJECT_ITEM = `
  query RgpIssueProjectItem($owner: String!, $name: String!, $number: Int!) {
    repository(owner: $owner, name: $name) {
      issue(number: $number) {
        projectItems(first: 20) {
          nodes {
            id
            project { id }
          }
        }
      }
    }
  }
`

export const ADD_TO_PROJECT = `
  mutation RgpAddToProject($project: ID!, $content: ID!) {
    addProjectV2ItemById(input: { projectId: $project, contentId: $content }) {
      item { id }
    }
  }`

export interface FieldOption {
  id: string
  name: string
  /** `GRAY | BLUE | GREEN | YELLOW | ORANGE | RED | PURPLE | PINK` on
   *  single-select options; absent on iterations and on synthetic fields whose
   *  options carry an API hex in `color` instead. */
  color?: string
  /** Set on assignee options; the picker draws it as an avatar. */
  avatarUrl?: string
  /** Set on assignee options; the field picker shows it in place of `name`. */
  login?: string
  /** Set on iteration options; the picker shows them under the title. */
  startDate?: string
  duration?: number
}

export interface ProjectField {
  id: string
  name: string
  dataType: string
  options: FieldOption[]
}

/** One project row, in the project's own board order — the order
 *  `updateProjectV2ItemPosition` reasons about. The selection store keys on
 *  `itemKey(item)` (repository and number); `contentId` is the Issue/PullRequest
 *  node id that rename and the mark verbs mutate. Draft issues and items the
 *  viewer cannot read are not here: they have no issue to edit. */
export interface ProjectItem {
  itemId: string
  number: number
  contentId: string
  title: string
  typename: 'Issue' | 'PullRequest'
  /** Read with the project: the row icon cannot say, because GitHub draws it from
   *  the item's Status. A pull request can also be `MERGED`. */
  state?: 'OPEN' | 'CLOSED' | 'MERGED'
  /** `owner/name`. Labels, assignees and issue types are repo-scoped, so a
   *  selection spanning repositories cannot resolve one set of option ids. */
  repo: string
  /** `createIssue` needs a repository node id, and so does every repo-scoped
   *  picker query. */
  repoId: string
}

interface FieldsResponse {
  user?: { projectV2: RawProject | null } | null
  organization?: { projectV2: RawProject | null } | null
}
interface RawProject {
  id: string
  fields: { pageInfo?: { hasNextPage: boolean }; nodes: RawField[] }
  items: { pageInfo: { hasNextPage: boolean; endCursor: string | null }; nodes: RawItem[] }
}
interface RawField {
  id: string
  name: string
  dataType: string
  options?: FieldOption[]
  configuration?: { iterations: { id: string; title: string; startDate: string; duration: number }[] }
}
interface RawItem {
  id: string
  /** `null` when the viewer cannot read the item. A draft issue is
   *  `{ __typename: 'DraftIssue' }` and carries none of the fields below. */
  content:
    | {
        __typename: 'Issue' | 'PullRequest'
        id: string
        number: number
        title: string
        state: 'OPEN' | 'CLOSED' | 'MERGED'
        repository: { id: string; nameWithOwner: string }
      }
    | { __typename: 'DraftIssue' }
    | null
}

export async function fetchProject(
  login: string,
  number: number,
  isOrg: boolean,
): Promise<{
  projectId: string
  fields: ProjectField[]
  /** More fields than the first 50 exist, so the list is cut. Export refuses to
   *  run on it; the other verbs never read a field they were not shown. */
  fieldsTruncated: boolean
  items: ProjectItem[]
}> {
  const query = isOrg ? ORG_PROJECT_FIELDS : USER_PROJECT_FIELDS
  const items: ProjectItem[] = []
  const seen = new Set<string>()
  let cursor: string | null = null
  let head: RawProject | null = null

  // Paged, not capped: a 143-item project used to lose every row past 100 —
  // `items.get(n)` returned undefined and the write was dropped without a word.
  do {
    const res: FieldsResponse = await request<FieldsResponse>(query, { login, number, cursor })
    const project: RawProject | null | undefined = (isOrg ? res.organization : res.user)
      ?.projectV2
    if (!project) throw new Error(`Project ${login}/${number} not found`)
    head ??= project
    for (const node of project.items.nodes) {
      // Pages come in board order, which someone else can change between two
      // requests, so an item can arrive on both. One item is one write, never two.
      if (seen.has(node.id)) continue
      seen.add(node.id)
      const c = node.content
      // An allowlist, not "has content": a draft has content with no repository,
      // and a future union member would be the same surprise.
      if (c?.__typename !== 'Issue' && c?.__typename !== 'PullRequest') continue
      items.push({
        itemId: node.id,
        number: c.number,
        contentId: c.id,
        title: c.title,
        typename: c.__typename,
        state: c.state,
        repo: c.repository.nameWithOwner,
        repoId: c.repository.id,
      })
    }
    cursor = project.items.pageInfo.hasNextPage ? project.items.pageInfo.endCursor : null
  } while (cursor !== null)

  return {
    projectId: head!.id,
    fields: head!.fields.nodes.map((f) => ({
      id: f.id,
      name: f.name,
      dataType: f.dataType,
      options:
        f.options ??
        f.configuration?.iterations.map(({ title: name, ...i }) => ({ ...i, name })) ??
        [],
    })),
    fieldsTruncated: head!.fields.pageInfo?.hasNextPage ?? false,
    items,
  }
}

export interface TransferRepo {
  id: string
  nameWithOwner: string
  isPrivate: boolean
  isArchived: boolean
  hasIssuesEnabled: boolean
  /** The viewer's role there (`READ`, `TRIAGE`, `WRITE`, …); null when GitHub does not say. */
  viewerPermission: string | null
}

/** Ten pages of a hundred. A larger account is cut here and `truncated` says so. */
export const REPO_PAGE_CAP = 10

interface OwnerReposResponse {
  repositoryOwner: {
    repositories: {
      pageInfo: { hasNextPage: boolean; endCursor: string | null }
      nodes: TransferRepo[]
    }
  } | null
}

export async function fetchOwnerRepos(
  owner: string,
): Promise<{ repos: TransferRepo[]; truncated: boolean }> {
  const repos: TransferRepo[] = []
  let after: string | null = null
  for (let page = 0; page < REPO_PAGE_CAP; page++) {
    const res: OwnerReposResponse = await request<OwnerReposResponse>(OWNER_REPOS, { owner, after })
    const list = res.repositoryOwner?.repositories
    if (!list) return { repos, truncated: false }
    repos.push(...list.nodes)
    if (!list.pageInfo.hasNextPage) return { repos, truncated: false }
    after = list.pageInfo.endCursor
  }
  return { repos, truncated: true }
}

/** One item's export cells. A custom field's value is keyed by field id: a
 *  number stays a `number`, so the CSV formula guard skips it, and everything
 *  else is already text. A field with no value has no key. The built-in fields
 *  (`created` to `subIssues`) are not field values: they come from the content,
 *  as the exact text GitHub sent, and are `''` when there is nothing to show. */
export interface ItemValues {
  id: string
  title: string
  repository: string
  assignees: string[]
  labels: string[]
  created: string
  updated: string
  closed: string
  parent: string
  issueType: string
  /** `completed / total`, or `''` for a pull request and an issue with no sub-issues. */
  subIssues: string
  values: Record<string, string | number>
}

type Connection<T> = { pageInfo: { hasNextPage: boolean }; nodes: T[] } | null | undefined

interface RawItemValue {
  __typename?: string
  field?: { id?: string }
  text?: string | null
  number?: number | null
  date?: string | null
  name?: string | null
  title?: string | null
  milestone?: { title: string } | null
  pullRequests?: Connection<{ number: number }>
  reviewers?: Connection<{ login?: string; name?: string }>
  options?: { name: string }[]
  issueFieldValue?: {
    __typename?: string
    textValue?: string
    dateValue?: string
    numberValue?: number
    name?: string
    multiValue?: string | null
  } | null
}

interface RawValuesNode {
  __typename?: string
  id?: string
  content?: {
    title?: string
    createdAt?: string | null
    updatedAt?: string | null
    closedAt?: string | null
    issueType?: { name: string } | null
    parent?: { title: string } | null
    subIssuesSummary?: { total: number; completed: number } | null
    repository?: { nameWithOwner: string }
    assignees?: Connection<{ login: string }>
    labels?: Connection<{ name: string }>
  } | null
  fieldValues?: Connection<RawItemValue>
}

const ITEM_VALUES_CHUNK = 100

/** A connection's nodes, or a throw if GitHub says there is another page. */
function whole<T>(connection: Connection<T>, what: string, id: string): T[] {
  if (connection?.pageInfo.hasNextPage) throw new Error(`${id} has more than one page of ${what}`)
  return connection?.nodes ?? []
}

/** The text of one field value, by its union member. `undefined` for a member
 *  this build does not know, which reads as an empty cell. */
function cellOf(v: RawItemValue, id: string): string | number | undefined {
  switch (v.__typename) {
    case 'ProjectV2ItemFieldTextValue':
      return v.text ?? undefined
    case 'ProjectV2ItemFieldNumberValue':
      return v.number ?? undefined
    case 'ProjectV2ItemFieldDateValue':
      return v.date ?? undefined
    case 'ProjectV2ItemFieldSingleSelectValue':
      return v.name ?? undefined
    case 'ProjectV2ItemFieldIterationValue':
      return v.title ?? undefined
    case 'ProjectV2ItemFieldMilestoneValue':
      return v.milestone?.title
    case 'ProjectV2ItemFieldPullRequestValue':
      return whole(v.pullRequests, 'pull requests', id)
        .map((p) => `#${p.number}`)
        .join(', ')
    case 'ProjectV2ItemFieldReviewerValue':
      return whole(v.reviewers, 'reviewers', id)
        .map((r) => r.login ?? r.name ?? '')
        .join(', ')
    case 'ProjectV2ItemFieldMultiSelectValue':
      return v.options?.map((o) => o.name).join(', ')
    case 'ProjectV2ItemIssueFieldValue':
      return issueFieldCell(v.issueFieldValue)
    // TRACKS and TRACKED_BY are GitHub's retired tasklists and have no value type: empty cells.
    default:
      return undefined
  }
}

/** The five members of `ProjectV2IssueFieldValues`, read through the aliases the query gave them. */
function issueFieldCell(v: RawItemValue['issueFieldValue']): string | number | undefined {
  switch (v?.__typename) {
    case 'IssueFieldTextValue':
      return v.textValue
    case 'IssueFieldDateValue':
      return v.dateValue
    case 'IssueFieldNumberValue':
      return v.numberValue
    case 'IssueFieldSingleSelectValue':
      return v.name
    case 'IssueFieldMultiSelectValue':
      return v.multiValue ?? undefined
    default:
      return undefined
  }
}

const subIssues = (summary: { total: number; completed: number } | null | undefined) =>
  summary && summary.total > 0 ? `${summary.completed} / ${summary.total}` : ''

/** Reads every id or throws; it never returns a partial set. A hundred ids a
 *  request, one request after another. */
export async function fetchItemValues(ids: string[]): Promise<ItemValues[]> {
  const rows: ItemValues[] = []
  for (let i = 0; i < ids.length; i += ITEM_VALUES_CHUNK) {
    const chunk = ids.slice(i, i + ITEM_VALUES_CHUNK)
    const res = await request<{ nodes: (RawValuesNode | null)[] }>(ITEM_VALUES, { ids: chunk })
    chunk.forEach((id, at) => {
      const node = res.nodes[at]
      if (!node || node.id !== id || !node.content) throw new Error(`Could not read item ${id}`)
      const values: Record<string, string | number> = {}
      for (const v of whole(node.fieldValues, 'field values', id)) {
        const fieldId = v.field?.id
        const cell = cellOf(v, id)
        if (fieldId !== undefined && cell !== undefined) values[fieldId] = cell
      }
      rows.push({
        id,
        title: node.content.title ?? '',
        repository: node.content.repository?.nameWithOwner ?? '',
        assignees: whole(node.content.assignees, 'assignees', id).map((a) => a.login),
        labels: whole(node.content.labels, 'labels', id).map((l) => l.name),
        created: node.content.createdAt ?? '',
        updated: node.content.updatedAt ?? '',
        closed: node.content.closedAt ?? '',
        parent: node.content.parent?.title ?? '',
        issueType: node.content.issueType?.name ?? '',
        subIssues: subIssues(node.content.subIssuesSummary),
        values,
      })
    })
  }
  return rows
}

/** What End Sprint and the progress view read: every item of one project, drafts included, with
 *  the four value kinds the sprint rules compare, plus each iteration field's dates. It is its
 *  own read, apart from `fetchProject`, which skips drafts: End Sprint moves them. The iteration
 *  fields come back on every page; only the first is used. */
export const SPRINT_ITEMS = `
  query RgpSprintItems($project: ID!, $cursor: String) {
    node(id: $project) {
      ... on ProjectV2 {
        fields(first: 50) {
          pageInfo { hasNextPage }
          nodes {
            ... on ProjectV2IterationField {
              id
              configuration {
                iterations { id title startDate duration }
                completedIterations { id title startDate duration }
              }
            }
          }
        }
        items(first: 100, after: $cursor) {
          pageInfo { hasNextPage endCursor }
          nodes {
            id
            content {
              __typename
              ... on DraftIssue { title }
              ... on Issue { title }
              ... on PullRequest { title }
            }
            fieldValues(first: 50) {
              pageInfo { hasNextPage }
              nodes {
                __typename
                ... on ProjectV2ItemFieldIterationValue {
                  iterationId field { ... on ProjectV2FieldCommon { id } }
                }
                ... on ProjectV2ItemFieldSingleSelectValue {
                  optionId field { ... on ProjectV2FieldCommon { id } }
                }
                ... on ProjectV2ItemFieldTextValue {
                  text field { ... on ProjectV2FieldCommon { id } }
                }
                ... on ProjectV2ItemFieldNumberValue {
                  number field { ... on ProjectV2FieldCommon { id } }
                }
              }
            }
          }
        }
      }
    }
  }`

export interface Iteration {
  id: string
  title: string
  /** `YYYY-MM-DD`. */
  startDate: string
  /** Days. The end date is `startDate + duration`, exclusive. */
  duration: number
}

/** One field's value on an item, by the kind the sprint rules compare. A date or any other kind
 *  is left out: nothing here reads it. */
export type SprintValue =
  { iterationId: string } | { optionId: string } | { text: string } | { number: number }

/** A project item as the sprint rules see it. A draft is an item like the rest. */
export interface SprintItem {
  id: string
  title: string
  /** Keyed by field id. */
  values: Record<string, SprintValue>
}

interface RawSprintValue {
  __typename?: string
  field?: { id?: string }
  iterationId?: string | null
  optionId?: string | null
  text?: string | null
  number?: number | null
}

interface RawSprintResponse {
  node: {
    fields: {
      pageInfo: { hasNextPage: boolean }
      nodes: {
        id?: string
        configuration?: { iterations: Iteration[]; completedIterations: Iteration[] }
      }[]
    }
    items: {
      pageInfo: { hasNextPage: boolean; endCursor: string | null }
      nodes: {
        id: string
        /** `null` when the viewer cannot read the item. */
        content: { __typename: string; title?: string } | null
        fieldValues: { pageInfo: { hasNextPage: boolean }; nodes: RawSprintValue[] }
      }[]
    }
  } | null
}

function sprintValue(v: RawSprintValue): SprintValue | undefined {
  switch (v.__typename) {
    case 'ProjectV2ItemFieldIterationValue':
      return v.iterationId == null ? undefined : { iterationId: v.iterationId }
    case 'ProjectV2ItemFieldSingleSelectValue':
      return v.optionId == null ? undefined : { optionId: v.optionId }
    case 'ProjectV2ItemFieldTextValue':
      return v.text == null ? undefined : { text: v.text }
    case 'ProjectV2ItemFieldNumberValue':
      return v.number == null ? undefined : { number: v.number }
    default:
      return undefined
  }
}

/** Reads every item or throws. A cut-off read would let an open item pass for done, or the
 *  reverse, and End Sprint writes on that, so it never returns a partial set. Pages go one after
 *  another. An item the viewer cannot read has no title and is not written, so it is not here. */
export async function fetchSprintData(
  projectId: string,
  sprintFieldId: string,
): Promise<{ iterations: Iteration[]; completedIterations: Iteration[]; items: SprintItem[] }> {
  const items: SprintItem[] = []
  const seen = new Set<string>()
  let cursor: string | null = null
  let head: RawSprintResponse['node'] = null

  do {
    const res: RawSprintResponse = await request<RawSprintResponse>(SPRINT_ITEMS, {
      project: projectId,
      cursor,
    })
    if (!res.node) throw new Error('Could not read the project')
    head ??= res.node
    for (const raw of res.node.items.nodes) {
      // Pages come in board order, which someone else can change between two requests.
      if (seen.has(raw.id)) continue
      seen.add(raw.id)
      if (!raw.content) continue
      if (raw.fieldValues.pageInfo.hasNextPage) {
        throw new Error(`${raw.id} has more than one page of field values`)
      }
      const values: Record<string, SprintValue> = {}
      for (const v of raw.fieldValues.nodes) {
        const value = sprintValue(v)
        if (value && v.field?.id !== undefined) values[v.field.id] = value
      }
      items.push({ id: raw.id, title: raw.content.title ?? '', values })
    }
    cursor = res.node.items.pageInfo.hasNextPage ? res.node.items.pageInfo.endCursor : null
  } while (cursor !== null)

  const field = head!.fields.nodes.find((f) => f.id === sprintFieldId)
  if (!field?.configuration) {
    // A field on a page we did not read is not a field that is gone.
    if (head!.fields.pageInfo.hasNextPage) {
      throw new Error('This project has more fields than one page can read')
    }
    throw new Error('The sprint field is not in this project any more')
  }
  return {
    iterations: field.configuration.iterations,
    completedIterations: field.configuration.completedIterations,
    items,
  }
}
