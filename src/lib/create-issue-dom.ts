import type { Chip } from '@/lib/command-bar'
import { pickItemId, projectFieldTasks } from '@/lib/create-issue-plan'
import { ISSUE_PROJECT_ITEM } from '@/lib/github'
import {
  groupLabelAbove,
  type IssueRef,
  issueRefOf,
  projectRows,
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

/** The live region GitHub updates on every successful create. RGP reads only
 *  the fact that it changed, never its wording — and never touches the Create
 *  button itself, because a second listener on it risks a double create. */
export const ANNOUNCEMENT = '[data-testid="issue-created-announcement"]'

export function createIssueDialog(): HTMLElement | null {
  return document.querySelector<HTMLElement>(DIALOG)
}

/** Idempotent, like `mountSlot` in the content script: GitHub's React can wipe
 *  the slot while re-rendering the container without touching the container
 *  itself, so presence is checked on the slot, not on a mark upstream. */
export function ensureFieldsSlot(dialog: HTMLElement): HTMLElement {
  const existing = dialog.querySelector<HTMLElement>('.rgp-ci-slot')
  if (existing) return existing
  const slot = document.createElement('div')
  slot.className = 'rgp-ci-slot'
  const container = dialog.querySelector<HTMLElement>(CONTAINER) ?? dialog
  const footer = container.querySelector<HTMLElement>(METADATA_FOOTER)
  if (footer) container.insertBefore(slot, footer)
  else container.append(slot)
  return slot
}

/** Issue numbers loaded in the table before the current create. The table sits
 *  behind a modal backdrop and cannot be scrolled, so the only way a number
 *  that is not in here appears is a create. */
let known = new Set<number>()

export function snapshotRows(): void {
  known = new Set(
    projectRows()
      .map(issueRefOf)
      .filter((r): r is IssueRef => r !== null)
      .map((r) => r.number),
  )
}

export function newRowRef(): IssueRef | null {
  return (
    projectRows()
      .map(issueRefOf)
      .find((r): r is IssueRef => r !== null && !known.has(r.number)) ?? null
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

  enqueueWrites(projectFieldTasks(itemId, projectId, chips, label), CREATE_RUN)
  // Re-arm for "Create more": the row just consumed is now part of the
  // baseline, so the next create is the next thing that isn't.
  snapshotRows()
}
