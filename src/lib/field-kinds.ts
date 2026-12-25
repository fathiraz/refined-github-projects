import type { Chip } from '@/lib/command-bar'
import {
  ADD_ASSIGNEES,
  ADD_BLOCKED_BY,
  ADD_COMMENT,
  ADD_LABELS,
  ADD_SUB_ISSUE,
  REMOVE_ASSIGNEES,
  REMOVE_BLOCKED_BY,
  REMOVE_LABELS,
  REMOVE_SUB_ISSUE,
  UPDATE_ISSUE_BODY,
  UPDATE_ISSUE_TITLE,
  UPDATE_ISSUE_TYPE,
  UPDATE_ITEM_FIELD,
  UPDATE_PR_BODY,
  UPDATE_PR_TITLE,
  type ProjectField,
  type ProjectItem,
} from '@/lib/github'
import type { WriteTask } from '@/lib/write-queue'

/**
 * GitHub's own issue fields and the three relationship fields are modelled as
 * synthetic `ProjectField`s. That is the whole trick: `filterFields`, `Chip`,
 * `Step`, `optionDomId` and every palette row already speak `ProjectField`, so
 * ten new fields cost one table and one dispatch instead of ten code paths.
 */
export const NATIVE_FIELDS: ProjectField[] = [
  { id: 'rgp:title', name: 'Title', dataType: 'RGP_TITLE', options: [] },
  { id: 'rgp:body', name: 'Description', dataType: 'RGP_BODY', options: [] },
  { id: 'rgp:comment', name: 'Comment', dataType: 'RGP_COMMENT', options: [] },
  { id: 'rgp:assignees', name: 'Assignees', dataType: 'RGP_ASSIGNEES', options: [] },
  { id: 'rgp:labels', name: 'Labels', dataType: 'RGP_LABELS', options: [] },
  { id: 'rgp:issueType', name: 'Issue type', dataType: 'RGP_ISSUE_TYPE', options: [] },
  { id: 'rgp:parent', name: 'Parent', dataType: 'RGP_PARENT', options: [] },
  { id: 'rgp:blockedBy', name: 'Blocked by', dataType: 'RGP_BLOCKED_BY', options: [] },
  { id: 'rgp:blocking', name: 'Blocking', dataType: 'RGP_BLOCKING', options: [] },
]

/** Which value picker the field step mounts. `none` means the field can never
 *  produce a chip and so never renders a row. */
export type Editor =
  | 'options'
  | 'typed'
  | 'line'
  | 'multiline'
  | 'user'
  | 'label'
  | 'issueType'
  | 'issue'
  | 'none'

export function editorOf(f: ProjectField): Editor {
  switch (f.dataType) {
    case 'RGP_TITLE':
      return 'line'
    case 'RGP_BODY':
    case 'RGP_COMMENT':
      return 'multiline'
    case 'RGP_ASSIGNEES':
      return 'user'
    case 'RGP_LABELS':
      return 'label'
    case 'RGP_ISSUE_TYPE':
      return 'issueType'
    case 'RGP_PARENT':
    case 'RGP_BLOCKED_BY':
    case 'RGP_BLOCKING':
      return 'issue'
    case 'TEXT':
    case 'NUMBER':
    case 'DATE':
      return 'typed'
    default:
      return f.options.length > 0 ? 'options' : 'none'
  }
}

/** Fields that hold a set, not a value — the bar can stage several chips for
 *  one of these, and each chip carries its own add/remove direction. */
const MULTI = new Set(['RGP_ASSIGNEES', 'RGP_LABELS', 'RGP_BLOCKED_BY', 'RGP_BLOCKING'])

export function isMulti(dataType: string): boolean {
  return MULTI.has(dataType)
}

/** Editors that must scope to one repository — a selection spanning
 *  repositories cannot resolve one set of option ids for these. Keyed on the
 *  editor kind the caller already computed, not on a second dataType table
 *  that could drift out of step with `editorOf`. */
export const REPO_SCOPED: readonly Editor[] = ['user', 'label', 'issueType']

/** Mockup 2d: "Recent holds the last three applied, pinned to the top." */
const RECENT_LIMIT = 3

/** Mockup 2d's four fixed sections, in render order. */
export type Section = 'Recent' | 'Issue properties' | 'Project fields' | 'Relationships'

export const SECTIONS: Section[] = [
  'Recent',
  'Issue properties',
  'Project fields',
  'Relationships',
]

const RELATIONSHIP = new Set(['RGP_PARENT', 'RGP_BLOCKED_BY', 'RGP_BLOCKING'])

/** A pinned field answers `'Recent'` and so stops matching its own section —
 *  that is what keeps one field from rendering as two rows under one
 *  `optionDomId`. */
export function sectionOf(f: ProjectField, recent: readonly string[] = []): Section {
  if (recent.includes(f.id)) return 'Recent'
  if (RELATIONSHIP.has(f.dataType)) return 'Relationships'
  return f.dataType.startsWith('RGP_') ? 'Issue properties' : 'Project fields'
}

/** Newest first, deduped, capped at `RECENT_LIMIT`. */
export function pushRecent(recent: readonly string[], fieldIds: readonly string[]): string[] {
  return [...new Set([...fieldIds, ...recent])].slice(0, RECENT_LIMIT)
}

/** Mockup 1a's hint column — the second line of every root row. */
const HINTS: Record<string, string> = {
  RGP_TITLE: 'Replace the title on every selected item',
  RGP_BODY: 'Replace the description body',
  RGP_COMMENT: 'Post the same comment on each item',
  RGP_ASSIGNEES: 'Add or remove assignees',
  RGP_LABELS: 'Add or remove labels',
  RGP_ISSUE_TYPE: 'Set the issue type',
  RGP_PARENT: 'Set or detach the parent issue',
  RGP_BLOCKED_BY: 'Link an issue that blocks these',
  RGP_BLOCKING: 'Link an issue these block',
  SINGLE_SELECT: 'Pick one option',
  ITERATION: 'Pick an iteration',
  TEXT: 'Type a value',
  NUMBER: 'Type a number',
  DATE: 'Pick a date',
}

export function hintOf(f: ProjectField): string {
  return HINTS[f.dataType] ?? 'Set a value'
}

/** Two chips are the same chip only if field, value and direction all match —
 *  otherwise `Labels + bug` would evict `Labels − wip`. */
export function chipKey(c: Chip): string {
  return `${c.fieldId} ${c.optionId ?? c.display} ${c.mode ?? ''}`
}

/** Each data type takes its own key on `ProjectV2FieldValue`. Moved here from
 *  `command-bar.ts`: `filterFields` needs `editorOf`/`isMulti` from this file,
 *  so `tasksForChip` importing `chipValue` back the other way would close an
 *  import cycle. Encoding a value by its `dataType` is this file's whole job
 *  anyway. Takes only the three fields it reads, so `duplicate-plan.ts` can
 *  call it with an `ItemFieldValue` instead of a fabricated `Chip`. */
export function chipValue(v: Pick<Chip, 'dataType' | 'optionId' | 'display'>): Record<
  string,
  unknown
> {
  switch (v.dataType) {
    case 'ITERATION':
      return { iterationId: v.optionId }
    case 'TEXT':
      return { text: v.display }
    case 'NUMBER':
      return { number: Number(v.display) }
    case 'DATE':
      return { date: v.display }
    default:
      return { singleSelectOptionId: v.optionId }
  }
}

export function distinctRepos(items: readonly ProjectItem[]): { id: string; repo: string }[] {
  const seen = new Map<string, string>()
  for (const i of items) if (!seen.has(i.repoId)) seen.set(i.repoId, i.repo)
  return [...seen].map(([id, repo]) => ({ id, repo })).sort((a, b) => a.repo.localeCompare(b.repo))
}

/**
 * One chip against one item becomes zero or more mutations. Zero happens on
 * purpose: an issue-only field meeting a selected pull request is skipped, not
 * written with a wrong id. `apply()` uses `flatMap`, so the empty array
 * disappears.
 */
export function tasksForChip(chip: Chip, item: ProjectItem, projectId: string): WriteTask[] {
  const one = (query: string, variables: Record<string, unknown>): WriteTask[] => [
    { query, variables, label: item.title },
  ]
  const issueOnly = item.typename === 'Issue'
  const removing = chip.mode === 'remove'
  // An item cannot be its own parent, blocker or blocked item, even if it was ticked after the chip was staged.
  const linkable = issueOnly && chip.optionId !== item.contentId

  switch (chip.dataType) {
    case 'RGP_TITLE':
      return one(issueOnly ? UPDATE_ISSUE_TITLE : UPDATE_PR_TITLE, {
        id: item.contentId,
        title: chip.display,
      })
    case 'RGP_BODY':
      return one(issueOnly ? UPDATE_ISSUE_BODY : UPDATE_PR_BODY, {
        id: item.contentId,
        body: chip.display,
      })
    case 'RGP_COMMENT':
      return one(ADD_COMMENT, { id: item.contentId, body: chip.display })
    case 'RGP_ASSIGNEES':
      return one(removing ? REMOVE_ASSIGNEES : ADD_ASSIGNEES, {
        id: item.contentId,
        ids: [chip.optionId],
      })
    case 'RGP_LABELS':
      return one(removing ? REMOVE_LABELS : ADD_LABELS, {
        id: item.contentId,
        ids: [chip.optionId],
      })
    case 'RGP_ISSUE_TYPE':
      return issueOnly ? one(UPDATE_ISSUE_TYPE, { id: item.contentId, type: chip.optionId }) : []
    case 'RGP_PARENT':
      return linkable
        ? one(removing ? REMOVE_SUB_ISSUE : ADD_SUB_ISSUE, {
            parent: chip.optionId,
            child: item.contentId,
          })
        : []
    case 'RGP_BLOCKED_BY':
      return linkable
        ? one(removing ? REMOVE_BLOCKED_BY : ADD_BLOCKED_BY, {
            id: item.contentId,
            blocker: chip.optionId,
          })
        : []
    case 'RGP_BLOCKING':
      // Same edge, read from the other end — the selected item is the blocker.
      return linkable
        ? one(removing ? REMOVE_BLOCKED_BY : ADD_BLOCKED_BY, {
            id: chip.optionId,
            blocker: item.contentId,
          })
        : []
    default:
      return one(UPDATE_ITEM_FIELD, {
        project: projectId,
        item: item.itemId,
        field: chip.fieldId,
        value: chipValue(chip),
      })
  }
}
