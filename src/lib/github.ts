import { request } from '@/lib/query-client'

const FIELDS = `
  id
  fields(first: 50) {
    nodes {
      ... on ProjectV2FieldCommon { id name dataType }
      ... on ProjectV2SingleSelectField { options { id name } }
      ... on ProjectV2IterationField {
        configuration { iterations { id title } }
      }
    }
  }
  items(first: 100, after: $cursor) {
    pageInfo { hasNextPage endCursor }
    nodes {
      id
      content {
        __typename
        ... on Issue { id number title }
        ... on PullRequest { id number title }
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

/** `afterId` omitted or null means "first in the list" — that is how Top of
 *  board is expressed, and why the first op of every run carries null. */
export const UPDATE_ITEM_POSITION = `
  mutation RgpUpdateItemPosition($project: ID!, $item: ID!, $after: ID) {
    updateProjectV2ItemPosition(
      input: { projectId: $project, itemId: $item, afterId: $after }
    ) { clientMutationId }
  }`

export const CLOSE_ISSUE = `
  mutation RgpCloseIssue($id: ID!) { closeIssue(input: { issueId: $id }) { issue { id } } }`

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

export interface ProjectField {
  id: string
  name: string
  dataType: string
  options: { id: string; name: string }[]
}

/** One project row, in the project's own board order — the order
 *  `updateProjectV2ItemPosition` reasons about. `number` is the issue/PR number
 *  the selection store keys on; `contentId` is the Issue/PullRequest node id
 *  that rename and the mark verbs mutate. */
export interface ProjectItem {
  itemId: string
  number: number
  contentId: string
  title: string
  typename: 'Issue' | 'PullRequest'
}

interface FieldsResponse {
  user?: { projectV2: RawProject | null } | null
  organization?: { projectV2: RawProject | null } | null
}
interface RawProject {
  id: string
  fields: { nodes: RawField[] }
  items: { pageInfo: { hasNextPage: boolean; endCursor: string | null }; nodes: RawItem[] }
}
interface RawField {
  id: string
  name: string
  dataType: string
  options?: { id: string; name: string }[]
  configuration?: { iterations: { id: string; title: string }[] }
}
interface RawItem {
  id: string
  content: { __typename: 'Issue' | 'PullRequest'; id: string; number: number; title: string } | null
}

export async function fetchProject(
  login: string,
  number: number,
  isOrg: boolean,
): Promise<{ projectId: string; fields: ProjectField[]; items: ProjectItem[] }> {
  const query = isOrg ? ORG_PROJECT_FIELDS : USER_PROJECT_FIELDS
  const items: ProjectItem[] = []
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
      if (!node.content) continue
      items.push({
        itemId: node.id,
        number: node.content.number,
        contentId: node.content.id,
        title: node.content.title,
        typename: node.content.__typename,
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
        f.options ?? f.configuration?.iterations.map((i) => ({ id: i.id, name: i.title })) ?? [],
    })),
    items,
  }
}
