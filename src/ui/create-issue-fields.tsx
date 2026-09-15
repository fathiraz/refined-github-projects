import { ChevronDownIcon, ChevronRightIcon } from '@primer/octicons-react'
import { type MutableRefObject, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { type Chip, filterFields } from '@/lib/command-bar'
import {
  addItemGroup,
  applyFieldsToNewIssue,
  createIssueDialog,
  ensureFieldsSlot,
  newRowRef,
  snapshotRows,
  watchAddItemGroup,
} from '@/lib/create-issue-dom'
import { useProjectFields } from '@/lib/use-project-fields'
import { FieldEditor } from '@/ui/field-editor'

/** Tracks GitHub's dialog and hands back the slot to render into. Mirrors the
 *  content script's own mount loop: re-check on every body mutation, coalesced
 *  to one animation frame, because GitHub's React can wipe the slot without
 *  touching the container it lives in. Snapshots the table's rows the moment
 *  the dialog appears, so the post-create diff has a baseline that predates
 *  the create.
 *
 *  GitHub tears down the whole dialog — announcement node included — on a
 *  successful create without ever mutating that node in place, so there is no
 *  "created" event to observe from inside it. With "Create more" ticked the
 *  dialog never closes between issues, either, so the dialog's own removal
 *  can't be the only signal: this same observer also applies as soon as a new
 *  row appears while the dialog is still open, guarded against re-entrancy so
 *  a slow apply isn't started twice for the same row. `chipsRef` is read at
 *  the moment either trigger fires, before `FieldsSection` unmounts under it,
 *  which is what keeps a staged chip from being silently dropped on create. */
function useFieldsSlot(
  chipsRef: MutableRefObject<Chip[]>,
  projectId: string | undefined,
): HTMLElement | null {
  const [slot, setSlot] = useState<HTMLElement | null>(null)
  const applyingRef = useRef(false)

  useEffect(() => {
    let scheduled = false

    function tryApply() {
      if (applyingRef.current) return
      if (!projectId || chipsRef.current.length === 0) return
      if (!newRowRef()) return
      applyingRef.current = true
      void applyFieldsToNewIssue(chipsRef.current, projectId).finally(() => {
        applyingRef.current = false
      })
    }

    const sync = () => {
      const dialog = createIssueDialog()
      setSlot((prev) => {
        if (dialog) {
          if (prev === null) snapshotRows()
          tryApply()
          return ensureFieldsSlot(dialog)
        }
        if (prev !== null) tryApply()
        return null
      })
    }
    sync()
    const observer = new MutationObserver(() => {
      if (scheduled) return
      scheduled = true
      requestAnimationFrame(() => {
        scheduled = false
        sync()
      })
    })
    observer.observe(document.body, { childList: true, subtree: true })
    const stopGroupWatch = watchAddItemGroup()
    return () => {
      observer.disconnect()
      stopGroupWatch()
    }
  }, [chipsRef, projectId])

  return slot
}

interface SectionProps {
  chipsRef: MutableRefObject<Chip[]>
}

/** Mockup 9b: one control per field type, whatever the schema returns —
 *  `FieldEditor` already dispatches on `dataType`, so there is nothing here to
 *  write per field. `items` is empty because only the repo-scoped editors
 *  (assignee, label, issue type) read it, and none of those are project
 *  fields. Mockup 9a's "three entry states" ships as two: blank, and the
 *  view's group reflected under the header. Converting a draft item is a
 *  follow-up (Q9/Q11). */
function FieldsSection({ chipsRef }: SectionProps) {
  const { fields } = useProjectFields()
  const [chips, setChips] = useState<Chip[]>([])
  const [open, setOpen] = useState<string | null>(null)
  const [collapsed, setCollapsed] = useState(false)

  // Q12: "Create more" keeps the chosen values. It does so by doing nothing —
  // the dialog stays open, so this component stays mounted and `chips` with
  // it. Closing the dialog unmounts it, and the next issue starts blank.
  // `chipsRef` mirrors `chips` for `useFieldsSlot`'s close handler, which runs
  // in the parent and outlives this component's own unmount.
  useEffect(() => {
    chipsRef.current = chips
  }, [chips, chipsRef])

  // `filterFields` with an empty query drops fields that have no editor.
  // `fields` is already project fields only — NATIVE_FIELDS (title, body,
  // assignees, labels, issue type, and the three relationships) lives in a
  // separate table the palette merges in, and is GitHub's job here (Q6).
  const editable = filterFields(fields, '', [])
  const group = addItemGroup()

  function setChip(chip: Chip) {
    setChips((prev) => [...prev.filter((c) => c.fieldId !== chip.fieldId), chip])
    setOpen(null)
  }

  return (
    <div className="rgp-ci-section">
      <button
        type="button"
        className="rgp-ci-head"
        aria-expanded={!collapsed}
        onClick={() => setCollapsed(!collapsed)}
      >
        {collapsed ? <ChevronRightIcon size={12} /> : <ChevronDownIcon size={12} />}
        <span>Project fields · {editable.length}</span>
      </button>
      {group ? <div className="rgp-ci-note">In {group} — set by this view</div> : null}
      {collapsed ? null : (
        <div className="rgp-ci-list">
          {editable.map((f) => {
            const chip = chips.find((c) => c.fieldId === f.id)
            return (
              <div key={f.id} className="rgp-ci-field">
                <button
                  type="button"
                  className="rgp-ci-row"
                  aria-expanded={open === f.id}
                  onClick={() => setOpen(open === f.id ? null : f.id)}
                >
                  <span className="rgp-ci-name">{f.name}</span>
                  <span className="rgp-ci-value">{chip ? chip.display : '—'}</span>
                </button>
                {open === f.id ? (
                  <div className="rgp-chip-unfold">
                    <FieldEditor
                      field={f}
                      items={[]}
                      initial={chip}
                      onCommit={setChip}
                      onCancel={() => setOpen(null)}
                    />
                  </div>
                ) : null}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

/** Mounted once from the content script's own root, so the injected section
 *  shares the one `QueryClient`, the one `ThemeProvider` and the one write
 *  queue (Q15). It renders nothing until GitHub's dialog is on screen. */
export function CreateIssueFields() {
  const chipsRef = useRef<Chip[]>([])
  const { projectId } = useProjectFields()
  const slot = useFieldsSlot(chipsRef, projectId)
  if (!slot || !projectId) return null
  return createPortal(<FieldsSection chipsRef={chipsRef} />, slot)
}
