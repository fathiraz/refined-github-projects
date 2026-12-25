import { Button, Checkbox, Dialog, Flash, FormControl, Spinner, TextInput } from '@primer/react'
import { CheckIcon } from '@primer/octicons-react'
import { useQuery } from '@tanstack/react-query'
import { type ReactNode, useEffect, useState } from 'react'
import { plural } from '@/lib/command-bar'
import { type DuplicateChoices, defaultChoices, duplicateTasks } from '@/lib/duplicate-plan'
import { NATIVE_FIELDS } from '@/lib/field-kinds'
import type { ProjectItem } from '@/lib/github'
import { fetchItemDetails, type ItemDetails } from '@/lib/item-details'
import { selection } from '@/lib/selection-store'
import { enqueueWrites } from '@/lib/write-queue'
import { FieldEditor } from '@/ui/field-editor'
import { BusyFlash } from '@/ui/palette'

/** One row per carried-over section — absent data (no assignees, no parent,
 *  …) simply doesn't produce a row. Milestone is out of scope (deviation
 *  #10): `ItemDetails.milestone` exists only for the hovercard, not here. */
type BoolKey = Exclude<keyof DuplicateChoices, 'title'>
type Row = { key: BoolKey; label: string }

function rowsFor(d: ItemDetails): Row[] {
  const rows: Row[] = []
  if (d.body) rows.push({ key: 'body', label: 'Description' })
  if (d.assignees.length > 0) rows.push({ key: 'assignees', label: `Assignees ${d.assignees.length}` })
  if (d.labels.length > 0) rows.push({ key: 'labels', label: `Labels ${d.labels.length}` })
  if (d.issueType) rows.push({ key: 'issueType', label: `Issue type ${d.issueType.name}` })
  if (d.fieldValues.length > 0) rows.push({ key: 'fields', label: `Fields ${d.fieldValues.length}` })
  if (d.blockedBy.length > 0) rows.push({ key: 'blockedBy', label: `Blocked by ${d.blockedBy.length}` })
  if (d.blocking.length > 0) rows.push({ key: 'blocking', label: `Blocking ${d.blocking.length}` })
  return rows
}

/** Mockup 1e's summary line — recomputed from the live toggles, not just the
 *  defaults, so unchecking a box updates it immediately. */
function summary(rows: Row[], choices: DuplicateChoices, hasParent: boolean): string {
  const total = rows.length + (hasParent ? 1 : 0)
  const on = rows.filter((r) => choices[r.key]).length + (hasParent && choices.parent ? 1 : 0)
  if (on === total) return 'Everything'
  if (on === 0) return 'Nothing'
  return `${on} of ${plural(total, 'section')}`
}

export interface DuplicateDialogProps {
  /** The one selected item. `undefined` only while the project query is still
   *  in flight — the bar gates the action to a selection of one. */
  item: ProjectItem | undefined
  projectId: string | undefined
  onClose: () => void
}

/** Without this, Primer's focus trap returns focus on close to whatever had
 *  it on open — the bar's own search input, since the palette's row click
 *  never steals it. That refocus fires the input's `onFocus`, which reopens
 *  the palette right behind the dialog it just closed. Redirecting the trap's
 *  return target to `document.body` breaks that loop. */
const RETURN_FOCUS = { current: document.body }

/** Mockup 1e: "the two-step wizard becomes one screen." A palette step is a
 *  dropdown, not a screen, so this is the one verb that gets a real Dialog.
 *  `onClose` is wired to Esc and the header's ✕ alike, and only ever drops
 *  the dialog — the selection behind it survives (Q1). */
export function DuplicateDialog({ item, projectId, onClose }: DuplicateDialogProps): ReactNode {
  const { data, isPending, isLoadingError, error } = useQuery({
    queryKey: ['itemDetails', item?.itemId ?? null],
    queryFn: () => fetchItemDetails(item!.itemId),
    enabled: item !== undefined,
    staleTime: 5 * 60_000,
  })

  const [choices, setChoices] = useState<DuplicateChoices | null>(null)
  const [bodyOverride, setBodyOverride] = useState<string | null>(null)
  const [more, setMore] = useState(false)
  const [editingBody, setEditingBody] = useState(false)
  const [busy, setBusy] = useState(false)

  // Seed from the fetched details the first time they arrive; further
  // re-renders (e.g. after firing with "Create more") keep the user's edits.
  const live = choices ?? (data ? defaultChoices(data) : null)

  // GitHub's own page bundles its own copy of Primer React, whose Escape
  // handling shares the same `document` and can call `preventDefault()`
  // first — Primer's `useOnEscapePress` then skips ours entirely, since it
  // no-ops once the event already has `defaultPrevented` set. A capture-phase
  // listener always runs before any bubble-phase listener, GitHub's included,
  // regardless of which one registered first. `stopPropagation` is what
  // keeps this from reaching `installShortcuts`'s bubble-phase listener
  // (src/lib/keyboard.ts): calling `onClose` here unmounts the dialog
  // synchronously, before the event dispatch even reaches the bubble phase,
  // which would otherwise make that listener's own "a dialog is open, leave
  // Escape to it" guard see no dialog and clear the selection underneath it.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        onClose()
      }
    }
    document.addEventListener('keydown', onKeyDown, true)
    return () => document.removeEventListener('keydown', onKeyDown, true)
  }, [onClose])

  if (isLoadingError) {
    return (
      <Dialog
        title="Deep duplicate"
        subtitle="Something went wrong while loading the item."
        width="xlarge"
        height="auto"
        onClose={onClose}
        returnFocusRef={RETURN_FOCUS}
      >
        <Flash variant="danger" role="alert">{error.message || 'An error occurred.'}</Flash>
        <div className="rgp-palette-foot">
          <Button size="small" onClick={onClose}>
            Close
          </Button>
        </div>
      </Dialog>
    )
  }

  if (!item || isPending || !data || !live) {
    return (
      <Dialog
        title="Deep duplicate"
        width="xlarge"
        height="auto"
        onClose={onClose}
        returnFocusRef={RETURN_FOCUS}
      >
        <div className="rgp-dup-loading">
          <Spinner size="small" />
        </div>
      </Dialog>
    )
  }

  const rows = rowsFor(data)
  const details = bodyOverride === null ? data : { ...data, body: bodyOverride }

  function toggle(key: BoolKey) {
    setChoices({ ...live!, [key]: !live![key] })
  }

  function fire() {
    if (!projectId) return
    const started = enqueueWrites(duplicateTasks(details, live!, projectId), {
      title: 'Duplicate',
      verb: 'Duplicating',
    })
    if (!started) {
      setBusy(true)
      return
    }
    if (more) {
      setChoices(defaultChoices(details))
      setBodyOverride(null)
    } else {
      selection.clear()
      onClose()
    }
  }

  return (
    <Dialog
      title={`Duplicate #${data.number}`}
      subtitle="Everything except relationships carries over by default — toggle what you want."
      width="xlarge"
      height="auto"
      onClose={onClose}
      returnFocusRef={RETURN_FOCUS}
    >
      <div className="rgp-dup-dialog">
        {busy ? <BusyFlash /> : null}
        <FormControl>
          <FormControl.Label>Title</FormControl.Label>
          <TextInput
            block
            value={live.title}
            onChange={(e) => setChoices({ ...live, title: e.target.value })}
          />
        </FormControl>
        <div className="rgp-dup-summary">Carrying over — {summary(rows, live, data.parent !== null)}</div>
        <div className="rgp-dup-grid">
          {rows.map((r) => (
            <button
              key={r.key}
              type="button"
              className="rgp-dup-row"
              aria-pressed={live[r.key]}
              onClick={() => toggle(r.key)}
            >
              <span className="rgp-dup-check">{live[r.key] ? <CheckIcon size={12} /> : null}</span>
              <span>{r.label}</span>
            </button>
          ))}
          {data.parent ? (
            <button
              key="parent"
              type="button"
              className="rgp-dup-row"
              aria-pressed={live.parent}
              onClick={() => toggle('parent')}
            >
              <span className="rgp-dup-check">{live.parent ? <CheckIcon size={12} /> : null}</span>
              <span>
                Parent #{data.parent.number} {data.parent.title}
              </span>
            </button>
          ) : null}
        </div>
        {live.body ? (
          editingBody ? (
            <div className="rgp-chip-unfold">
              <FieldEditor
                field={NATIVE_FIELDS[1]}
                items={[item]}
                initial={{
                  fieldId: NATIVE_FIELDS[1].id,
                  fieldName: NATIVE_FIELDS[1].name,
                  dataType: NATIVE_FIELDS[1].dataType,
                  optionId: null,
                  display: details.body,
                }}
                onCommit={(chip) => {
                  setBodyOverride(chip.display)
                  setEditingBody(false)
                }}
                onCancel={() => setEditingBody(false)}
              />
            </div>
          ) : (
            <button type="button" className="rgp-dup-edit-body" onClick={() => setEditingBody(true)}>
              Edit description before creating · same as source
            </button>
          )
        ) : null}
        <div className="rgp-palette-foot">
          <FormControl>
            <Checkbox checked={more} onChange={(e) => setMore(e.target.checked)} />
            <FormControl.Label>Create more</FormControl.Label>
          </FormControl>
          <Button size="small" variant="invisible" onClick={onClose}>
            Cancel
          </Button>
          <Button size="small" variant="primary" onClick={fire}>
            Duplicate
          </Button>
        </div>
      </div>
    </Dialog>
  )
}
