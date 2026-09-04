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
  items(first: 100) {
    nodes {
      id
      content {
        ... on Issue { number }
        ... on PullRequest { number }
      }
    }
  }`

export const USER_PROJECT_FIELDS = `
  query RgpUserProjectFields($login: String!, $number: Int!) {
    user(login: $login) { projectV2(number: $number) { ${FIELDS} } }
  }`

export const ORG_PROJECT_FIELDS = `
  query RgpOrgProjectFields($login: String!, $number: Int!) {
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

export interface ProjectField {
  id: string
  name: string
  dataType: string
  options: { id: string; name: string }[]
}

interface FieldsResponse {
  user?: { projectV2: RawProject | null } | null
  organization?: { projectV2: RawProject | null } | null
}
interface RawProject {
  id: string
  fields: { nodes: RawField[] }
  items: { nodes: RawItem[] }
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
  content: { number: number } | null
}

export async function fetchProjectFields(
  login: string,
  number: number,
  isOrg: boolean,
): Promise<{ projectId: string; fields: ProjectField[]; itemIds: Map<number, string> }> {
  const res = await request<FieldsResponse>(isOrg ? ORG_PROJECT_FIELDS : USER_PROJECT_FIELDS, {
    login,
    number,
  })
  const project = (isOrg ? res.organization : res.user)?.projectV2
  if (!project) throw new Error(`Project ${login}/${number} not found`)

  return {
    projectId: project.id,
    fields: project.fields.nodes.map((f) => ({
      id: f.id,
      name: f.name,
      dataType: f.dataType,
      options:
        f.options ?? f.configuration?.iterations.map((i) => ({ id: i.id, name: i.title })) ?? [],
    })),
    itemIds: new Map(
      project.items.nodes.flatMap((i) => (i.content ? [[i.content.number, i.id] as const] : [])),
    ),
  }
}
