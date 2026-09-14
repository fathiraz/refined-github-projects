import { ChevronDownIcon, ChevronRightIcon } from '@primer/octicons-react'
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { type Chip, filterFields } from '@/lib/command-bar'
import {
  ANNOUNCEMENT,
  addItemGroup,
  applyFieldsToNewIssue,
  createIssueDialog,
  ensureFieldsSlot,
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
 *  the create. */
function useFieldsSlot(): HTMLElement | null {
  const [slot, setSlot] = useState<HTMLElement | null>(null)

  useEffect(() => {
    let scheduled = false
    const sync = () => {
      const dialog = createIssueDialog()
      if (!dialog) {
        setSlot(null)
        return
      }
      setSlot((prev) => {
        if (prev === null) snapshotRows()
        return ensureFieldsSlot(dialog)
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
  }, [])

  return slot
}

/** Fires `onCreated` each time GitHub announces a successful create. Reading
 *  the live region rather than the Create button is what keeps RGP out of the
 *  submit path — a second listener there risks a double create (Q7). */
function useCreated(onCreated: () => void): void {
  useEffect(() => {
    const node = document.querySelector(ANNOUNCEMENT)
    if (!node) return
    const observer = new MutationObserver(onCreated)
    observer.observe(node, { childList: true, subtree: true, characterData: true })
    return () => observer.disconnect()
  }, [onCreated])
}

interface SectionProps {
  projectId: string
}

/** Mockup 9b: one control per field type, whatever the schema returns —
 *  `FieldEditor` already dispatches on `dataType`, so there is nothing here to
 *  write per field. `items` is empty because only the repo-scoped editors
 *  (assignee, label, issue type) read it, and none of those are project
 *  fields. Mockup 9a's "three entry states" ships as two: blank, and the
 *  view's group reflected under the header. Converting a draft item is a
 *  follow-up (Q9/Q11). */
function FieldsSection({ projectId }: SectionProps) {
  const { fields } = useProjectFields()
  const [chips, setChips] = useState<Chip[]>([])
  const [open, setOpen] = useState<string | null>(null)
  const [collapsed, setCollapsed] = useState(false)

  // Q12: "Create more" keeps the chosen values. It does so by doing nothing —
  // the dialog stays open, so this component stays mounted and `chips` with
  // it. Closing the dialog unmounts it, and the next issue starts blank.
  useCreated(() => {
    void applyFieldsToNewIssue(chips, projectId)
  })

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
  const slot = useFieldsSlot()
  const { projectId } = useProjectFields()
  if (!slot || !projectId) return null
  return createPortal(<FieldsSection projectId={projectId} />, slot)
}
