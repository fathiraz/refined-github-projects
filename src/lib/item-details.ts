import { request } from '@/lib/query-client'

export const ITEM_DETAILS = `
  query RgpItemDetails($itemId: ID!) {
    node(id: $itemId) {
      ... on ProjectV2Item {
        id
        content {
          ... on Issue {
            id
            number
            title
            body
            state
            repository { id nameWithOwner }
            assignees(first: 10) { nodes { id login } }
            labels(first: 20) { nodes { id name color } }
            issueType { id name color }
            milestone { id title }
            parent { id number title repository { nameWithOwner } }
            blockedBy(first: 20) { nodes { id number title } }
            blocking(first: 20) { nodes { id number title } }
          }
        }
        fieldValues(first: 50) {
          nodes {
            ... on ProjectV2ItemFieldTextValue {
              text
              field { ... on ProjectV2FieldCommon { id name dataType } }
            }
            ... on ProjectV2ItemFieldNumberValue {
              number
              field { ... on ProjectV2FieldCommon { id name dataType } }
            }
            ... on ProjectV2ItemFieldDateValue {
              date
              field { ... on ProjectV2FieldCommon { id name dataType } }
            }
            ... on ProjectV2ItemFieldSingleSelectValue {
              optionId name color
              field { ... on ProjectV2FieldCommon { id name dataType } }
            }
            ... on ProjectV2ItemFieldIterationValue {
              iterationId title
              field { ... on ProjectV2FieldCommon { id name dataType } }
            }
          }
        }
      }
    }
  }`

export interface ItemFieldValue {
  fieldId: string
  fieldName: string
  /** The field's own `dataType`, straight off the value node's `field`. This is
   *  what lets a duplicate re-encode a NUMBER, DATE or ITERATION value through
   *  `chipValue` correctly, without threading the project's field list into
   *  `duplicateTasks`. */
  dataType: string
  /** Rendered value. Empty fields are dropped, so the hovercard grid and the
   *  duplicate carry-over list only ever show fields that actually have one. */
  display: string
  /** Present on single-select values only — the swatch source. */
  color?: string
  /** The id a duplicate re-writes; null for text, number and date. */
  optionId: string | null
}

export interface ItemDetails {
  itemId: string
  contentId: string
  number: number
  title: string
  body: string
  state: string
  repo: string
  repoId: string
  assignees: { id: string; login: string }[]
  labels: { id: string; name: string; color: string }[]
  issueType: { id: string; name: string; color: string } | null
  /** Read-only. Milestone is not an editable field in this scope (Self-review
   *  deviation #10) — the 1g hovercard displays it, nothing writes it. */
  milestone: { id: string; title: string } | null
  parent: { id: string; number: number; title: string; repo: string } | null
  blockedBy: { id: string; number: number; title: string }[]
  blocking: { id: string; number: number; title: string }[]
  fieldValues: ItemFieldValue[]
}

interface RawValue {
  text?: string
  number?: number
  date?: string
  optionId?: string
  iterationId?: string
  name?: string
  title?: string
  color?: string
  field?: { id: string; name: string; dataType: string }
}

/** GitHub's built-in default fields (Title, Assignees, Labels, Milestone,
 *  Repository, …) surface through the same value shapes as real custom
 *  fields — `TITLE` rides on `ProjectV2ItemFieldTextValue` exactly like a
 *  custom text field — but `updateProjectV2ItemFieldValue` rejects all of
 *  them outside draft issues. `ItemDetails` already carries each of those
 *  (`title`, `assignees`, `labels`, …) as its own typed property, so this
 *  is a pure exclusion, not a second source of truth. */
const CUSTOM_FIELD_TYPES = new Set(['TEXT', 'NUMBER', 'DATE', 'SINGLE_SELECT', 'ITERATION'])

/** One value node collapses to one `{dataType, display, optionId}` triple.
 *  Nodes with no `field`, or whose field is one of GitHub's built-ins, drop out. */
function flatten(node: RawValue): ItemFieldValue | null {
  if (!node.field || !CUSTOM_FIELD_TYPES.has(node.field.dataType)) return null
  const display =
    node.name ?? node.title ?? node.text ?? node.date ?? (node.number?.toString() || '')
  if (display === '') return null
  return {
    fieldId: node.field.id,
    fieldName: node.field.name,
    dataType: node.field.dataType,
    display,
    color: node.color,
    optionId: node.optionId ?? node.iterationId ?? null,
  }
}

export async function fetchItemDetails(itemId: string): Promise<ItemDetails> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const res = await request<{ node: Record<string, any> | null }>(ITEM_DETAILS, { itemId })
  const node = res.node
  const c = node?.content
  if (!node || !c) throw new Error(`Item ${itemId} has no issue content`)
  return {
    itemId: node.id,
    contentId: c.id,
    number: c.number,
    title: c.title,
    body: c.body ?? '',
    state: c.state,
    repo: c.repository.nameWithOwner,
    repoId: c.repository.id,
    assignees: c.assignees?.nodes ?? [],
    labels: c.labels?.nodes ?? [],
    issueType: c.issueType ?? null,
    milestone: c.milestone ?? null,
    parent: c.parent
      ? {
          id: c.parent.id,
          number: c.parent.number,
          title: c.parent.title,
          repo: c.parent.repository.nameWithOwner,
        }
      : null,
    blockedBy: c.blockedBy?.nodes ?? [],
    blocking: c.blocking?.nodes ?? [],
    fieldValues: (node.fieldValues?.nodes ?? [])
      .map(flatten)
      .filter((v: ItemFieldValue | null): v is ItemFieldValue => v !== null),
  }
}
