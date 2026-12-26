import type { Chip } from '@/lib/command-bar'
import { pickItemId, projectFieldTasks } from '@/lib/create-issue-plan'
import { ISSUE_PROJECT_ITEM } from '@/lib/github'
import {
  groupLabelAbove,
  type IssueRef,
  issueRefOf,
  projectRows,
  refKey,
} from '@/lib/project-table-dom'
import { request } from '@/lib/query-client'
import { enqueueWrites, reportFailure, type QueueRun } from '@/lib/write-queue'

/** GitHub's own create-issue dialog, matched on the one class prefix that
 *  survives a deploy. The page can hold other Primer dialogs (Delete, Archive),
 *  so `[role="dialog"]` alone is not enough. */
const DIALOG = '[role="dialog"][class*="CreateIssueDialogContainer"]'

/** Its body column, and the metadata footer the RGP section sits above — this
 *  is mockup 9a's "project fields inline, under the description". */
const CONTAINER = '[class*="CreateIssueContainer"]'
const METADATA_FOOTER = '[class*="MetadataFooter"]'

export function createIssueDialog(): HTMLElement | null {
  return document.querySelector<HTMLElement>(DIALOG)
}

/** Idempotent, like `mountSlot` in the content script: GitHub's React can wipe the slot while
 *  re-rendering the container without touching the container itself, and mounts the title and
 *  description after the footer, so presence and position are checked on the slot every call. */
export function ensureFieldsSlot(dialog: HTMLElement): HTMLElement {
  const existing = dialog.querySelector<HTMLElement>('.rgp-ci-slot')
  const slot = existing ?? document.createElement('div')
  slot.className = 'rgp-ci-slot'
  const container = dialog.querySelector<HTMLElement>(CONTAINER) ?? dialog
  const footer = container.querySelector<HTMLElement>(METADATA_FOOTER)
  const misplaced = footer && slot.nextElementSibling !== footer
  if (misplaced && !slot.contains(document.activeElement)) footer.before(slot)
  else if (!footer && !existing) container.append(slot)
  return slot
}

/** Issues loaded in the table before the current create, by repository and
 *  number. The table sits behind a modal backdrop and cannot be scrolled, so the
 *  only way an issue that is not in here appears is a create. */
let known = new Set<string>()

export function snapshotRows(): void {
  known = new Set(
    projectRows()
      .map(issueRefOf)
      .filter((r): r is IssueRef => r !== null)
      .map(refKey),
  )
}

export function newRowRef(): IssueRef | null {
  return (
    projectRows()
      .map(issueRefOf)
      .find((r): r is IssueRef => r !== null && !known.has(refKey(r))) ?? null
  )
}

/** How long to wait for GitHub to mount the new row. Past this the issue
 *  exists but is not in this view — a collapsed group, or a filter that
 *  excludes it — and Q13 says say so rather than guess at an item id.
 *  ponytail: a 250ms poll, not a third MutationObserver; the window is short
 *  and the predicate is two DOM reads. */
const RESOLVE_TIMEOUT_MS = 10_000
const POLL_MS = 250

function waitForNewRow(): Promise<IssueRef | null> {
  return new Promise((resolve) => {
    const deadline = Date.now() + RESOLVE_TIMEOUT_MS
    const timer = setInterval(() => {
      const ref = newRowRef()
      if (ref === null && Date.now() < deadline) return
      clearInterval(timer)
      resolve(ref)
    }, POLL_MS)
  })
}

/** Mockup 9a's "prefilled from the view". The group whose `Add item` row was
 *  used already fixes one field, and GitHub applies it itself — RGP reflects
 *  it so the section doesn't look like it's ignoring the view, and never
 *  re-writes it (Q8). */
let group: string | null = null

export function addItemGroup(): string | null {
  return group
}

export function watchAddItemGroup(): () => void {
  const onFocus = (e: FocusEvent) => {
    const el = e.target as HTMLElement | null
    if (!el?.matches('input[role="combobox"]')) return
    // The bar's own input is a combobox too, and is not in a row — leaving
    // `group` alone there is what keeps clicking the bar from erasing it.
    const row = el.closest<HTMLElement>('[role="row"]')
    if (!row) return
    group = groupLabelAbove(row)
  }
  document.addEventListener('focusin', onFocus, true)
  return () => document.removeEventListener('focusin', onFocus, true)
}

export function clearAddItemGroup(): void {
  group = null
}

/** GitHub's own inline `Add item` row is the only creation entry point left;
 *  the palette's `New issue` row just hands the user to it. Returns false when
 *  the view has no such row, so the caller can leave the palette open rather
 *  than close it onto nothing. */
export function focusAddItem(): boolean {
  const input = document.querySelector<HTMLInputElement>('[role="row"] input[role="combobox"]')
  if (!input) return false
  input.scrollIntoView({ block: 'center' })
  input.focus()
  return true
}

/** Evidence the Create button was actually pressed, not Cancel or Escape — a
 *  passive capture-phase listener that never calls `preventDefault` or
 *  `stopPropagation`, so it carries none of the double-create risk Q7 rules
 *  out for a listener that intercepts. Cleared the moment it's consumed, so
 *  "Create more"'s Nth click is only evidence for the Nth row. */
let createClicked = false

/** GitHub refuses a create on an empty title and leaves the dialog open, so neither a click on
 *  Create nor Cmd/Ctrl+Enter is evidence until the title of the dialog around the target has text. */
function hasTitle(target: EventTarget | null): boolean {
  const dialog = target instanceof Element ? target.closest(DIALOG) : null
  return !!dialog?.querySelector<HTMLInputElement>('input[placeholder="Title"]')?.value.trim()
}

export function watchCreateClick(): () => void {
  const onClick = (e: MouseEvent) => {
    const el = e.target as HTMLElement | null
    if (el?.closest('[data-testid="create-issue-button"]') && hasTitle(el)) createClicked = true
  }
  document.addEventListener('click', onClick, true)
  return () => document.removeEventListener('click', onClick, true)
}

/** Cmd/Ctrl+Enter inside the dialog submits GitHub's form with no click on the button: the same
 *  evidence, from the same kind of passive listener. A plain Enter, or one outside it, is none. */
export function watchCreateKey(): () => void {
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && hasTitle(e.target)) createClicked = true
  }
  document.addEventListener('keydown', onKey, true)
  return () => document.removeEventListener('keydown', onKey, true)
}

export function createWasClicked(): boolean {
  return createClicked
}

export function clearCreateClick(): void {
  createClicked = false
}

export type ApplyDecision = 'none' | 'apply'

/**
 * Whether applying the staged fields is worth attempting right now, pulled
 * out as a pure function so this state machine — which cost three separate
 * live-QA regressions in Task 7 (dialog-close timing, "Create more"'s
 * mid-session row, and a false failure report on Cancel) — is covered by the
 * test suite instead of another manual browser walk.
 *
 * `clicked` is evidence the Create button was actually pressed: without it,
 * closing the dialog via Cancel or Escape must never attempt an apply, and a
 * row that appears mid-session for some unrelated reason must never be
 * attributed to a click meant for a different issue.
 */
export function decideApply(input: {
  hadDialog: boolean
  hasDialog: boolean
  hasNewRow: boolean
  clicked: boolean
}): ApplyDecision {
  if (!input.clicked) return 'none'
  if (input.hasDialog) {
    // Still open: only "Create more" reaches here, and only once the new row
    // is actually visible — the next mutation frame catches it otherwise, so
    // there is no need to poll here.
    return input.hadDialog && input.hasNewRow ? 'apply' : 'none'
  }
  // Just closed: the row may not have rendered yet (a plain single create) —
  // apply unconditionally and let applyFieldsToNewIssue's own waitForNewRow()
  // poll for it, instead of gating on a synchronous check that would
  // silently drop the pending writes.
  return input.hadDialog ? 'apply' : 'none'
}

export const CREATE_RUN: QueueRun = { title: 'New issue', verb: 'Applying fields' }

/**
 * Mockup 9c. Called once per successful create: wait for the row, resolve its
 * project item, then hand the field writes to the same queue every other verb
 * uses (Q13 — one progress surface, one Retry). The lookup is awaited outside
 * the queue so the card counts fields, not plumbing, and so a create with no
 * fields set enqueues nothing at all.
 */
export async function applyFieldsToNewIssue(
  chips: readonly Chip[],
  projectId: string,
): Promise<void> {
  if (chips.length === 0) return
  const ref = await waitForNewRow()
  if (!ref) {
    reportFailure(CREATE_RUN, 'New issue', "The new issue didn't appear in this view — fields not applied.")
    return
  }
  // Re-arm immediately: every exit from here down has already consumed this
  // row, and "Create more"'s next diff needs a baseline that includes it.
  // Re-arming only after a successful enqueue left every earlier failure
  // path (resolve error, wrong project) re-finding the same row on the next
  // mutation frame, looping the ISSUE_PROJECT_ITEM query against it.
  snapshotRows()

  const label = `#${ref.number}`
  let itemId = ''
  try {
    const data = await request(ISSUE_PROJECT_ITEM, {
      owner: ref.owner,
      name: ref.name,
      number: ref.number,
    })
    itemId = pickItemId(data, projectId)
  } catch (e) {
    reportFailure(CREATE_RUN, label, e instanceof Error ? e.message : String(e))
    return
  }

  if (itemId === '') {
    reportFailure(CREATE_RUN, label, `${label} created, but it isn't in this project — fields not applied.`)
    return
  }

  if (!enqueueWrites(projectFieldTasks(itemId, projectId, chips, label), CREATE_RUN)) {
    reportFailure(CREATE_RUN, label, 'Another run is still in progress — fields not applied.')
  }
}
