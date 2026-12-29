import { ChevronDownIcon, ChevronRightIcon } from '@primer/octicons-react'
import {
  type Dispatch,
  type MutableRefObject,
  type SetStateAction,
  useEffect,
  useRef,
  useState,
} from 'react'
import { createPortal } from 'react-dom'
import { type Chip, filterFields } from '@/lib/command-bar'
import {
  CREATE_RUN,
  addItemGroup,
  applyFieldsToNewIssue,
  clearAddItemGroup,
  clearCreateClick,
  createIssueDialog,
  createWasClicked,
  decideApply,
  ensureFieldsSlot,
  newRowRef,
  snapshotRows,
  watchAddItemGroup,
  watchCreateClick,
  watchCreateKey,
} from '@/lib/create-issue-dom'
import { useProjectFields } from '@/lib/use-project-fields'
import { reportFailure } from '@/lib/write-queue'
import { FieldEditor } from '@/ui/field-editor'

/** Tracks GitHub's dialog and hands back the slot to render into. Mirrors the
 *  content script's own mount loop: re-check on every body mutation, coalesced
 *  to one animation frame, because GitHub's React can wipe the slot without
 *  touching the container it lives in.
 *
 *  GitHub tears down the whole dialog on a successful create without ever
 *  mutating anything in place first, so there is no "created" event to
 *  observe from inside it. `decideApply` stands in for one, fed by a passive
 *  click listener on the Create button (never touching the event, so this
 *  never sits in GitHub's submit path — Q7) and the dialog's own open/closed
 *  transition. With "Create more" ticked the dialog never closes between
 *  issues, so the dialog's own removal can't be the only signal: the same
 *  check also applies as soon as a new row appears while the dialog is still
 *  open, guarded against re-entrancy so a slow apply isn't started twice for
 *  the same row, and against a row that appears for reasons unrelated to this
 *  session's own click. `chipsRef` is read at the moment either trigger
 *  fires, before `FieldsSection` unmounts under it, which is what keeps a
 *  staged chip from being silently dropped on create. Every side effect lives
 *  in `sync()` itself, not in `setSlot`'s updater — React does not guarantee a
 *  state updater runs exactly once. */
function useFieldsSlot(
  chipsRef: MutableRefObject<Chip[]>,
  setChips: (chips: Chip[]) => void,
  projectId: string | undefined,
): HTMLElement | null {
  const [slot, setSlot] = useState<HTMLElement | null>(null)
  const applyingRef = useRef(false)
  const openRef = useRef(false)

  useEffect(() => {
    let scheduled = false

    function tryApply() {
      if (applyingRef.current) return
      if (!projectId) return
      // Nothing staged: the create still counts, so consume it and re-baseline, or its row stays "new"
      // and chips staged for the next issue would be applied to it.
      if (chipsRef.current.length === 0) {
        clearCreateClick()
        snapshotRows()
        return
      }
      // Only cleared once an apply actually starts — leaving it set while
      // `applyingRef` guards a prior in-flight apply lets the next sync()
      // tick retry once that apply finishes, instead of a fast second
      // "Create more" create silently losing its click evidence.
      clearCreateClick()
      applyingRef.current = true
      void applyFieldsToNewIssue(chipsRef.current, projectId).finally(() => {
        applyingRef.current = false
      })
    }

    const sync = () => {
      const dialog = createIssueDialog()
      const hadDialog = openRef.current
      const hasDialog = dialog !== null

      // A new dialog starts with no evidence of a create: a refused or empty one never expires itself.
      if (hasDialog && !hadDialog) {
        snapshotRows()
        clearCreateClick()
      }
      if (!hasDialog && hadDialog) clearAddItemGroup()

      const decision = decideApply({
        hadDialog,
        hasDialog,
        hasNewRow: newRowRef() !== null,
        clicked: createWasClicked(),
      })
      // An earlier apply still running makes `tryApply` skip this create.
      const busy = applyingRef.current
      if (decision === 'apply') {
        tryApply()
      }
      // The dialog is really gone, and an apply has read what was staged: the next one starts blank.
      if (!hasDialog && hadDialog) {
        // A skipped create keeps its click evidence for a later retry, but with the dialog gone
        // its chips are about to be dropped: say so rather than lose them silently.
        if (decision === 'apply' && busy && chipsRef.current.length > 0) {
          reportFailure(
            CREATE_RUN,
            'New issue',
            "Project fields weren't set on the new issue. Set them from the table.",
          )
        }
        setChips([])
      }

      openRef.current = hasDialog
      setSlot(hasDialog ? ensureFieldsSlot(dialog!) : null)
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
    const stopClickWatch = watchCreateClick()
    const stopKeyWatch = watchCreateKey()
    return () => {
      observer.disconnect()
      stopGroupWatch()
      stopClickWatch()
      stopKeyWatch()
    }
  }, [chipsRef, setChips, projectId])

  return slot
}

interface SectionProps {
  chips: Chip[]
  setChips: Dispatch<SetStateAction<Chip[]>>
}

/** Mockup 9b: one control per field type, whatever the schema returns —
 *  `FieldEditor` already dispatches on `dataType`, so there is nothing here to
 *  write per field. `items` is empty because only the repo-scoped editors
 *  (assignee, label, issue type) read it, and none of those are project
 *  fields. Mockup 9a's "three entry states" ships as two: blank, and the
 *  view's group reflected under the header. Converting a draft item is a
 *  follow-up (Q9/Q11). */
function FieldsSection({ chips, setChips }: SectionProps) {
  const { fields } = useProjectFields()
  const [open, setOpen] = useState<string | null>(null)
  const [collapsed, setCollapsed] = useState(false)
  const listRef = useRef<HTMLDivElement | null>(null)
  const rowRefs = useRef(new Map<string, HTMLButtonElement | null>())

  // Esc inside an unfolded field editor closes only that editor and returns
  // focus to its row button, before GitHub's create-issue dialog sees it.
  useEffect(() => {
    if (open === null) return
    const id = open
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      if (!listRef.current?.contains(e.target as Node)) return
      e.preventDefault()
      e.stopPropagation()
      e.stopImmediatePropagation()
      setOpen(null)
      rowRefs.current.get(id)?.focus()
    }
    document.addEventListener('keydown', onKey, true)
    return () => document.removeEventListener('keydown', onKey, true)
  }, [open])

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
        <span>Project fields ({editable.length})</span>
      </button>
      {group ? <div className="rgp-ci-note">Will be added to {group}</div> : null}
      {collapsed ? null : (
        <div ref={listRef} className="rgp-ci-list">
          {editable.map((f) => {
            const chip = chips.find((c) => c.fieldId === f.id)
            return (
              <div key={f.id} className="rgp-ci-field">
                <button
                  ref={(el) => {
                    if (el) rowRefs.current.set(f.id, el)
                    else rowRefs.current.delete(f.id)
                  }}
                  type="button"
                  className="rgp-ci-row"
                  aria-expanded={open === f.id}
                  onClick={() => setOpen(open === f.id ? null : f.id)}
                >
                  <span className="rgp-ci-name">{f.name}</span>
                  <span className="rgp-ci-value">{chip ? chip.display : 'Not set'}</span>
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
  // Held here, above the portal: GitHub wiping the slot makes a new one, which remounts the section.
  // "Create more" keeps them because the dialog stays open; `useFieldsSlot` drops them when it closes.
  const [chips, setChips] = useState<Chip[]>([])
  // `chipsRef` mirrors `chips` for `useFieldsSlot`'s close handler, which reads it synchronously.
  const chipsRef = useRef<Chip[]>([])
  useEffect(() => {
    chipsRef.current = chips
  }, [chips])
  const { projectId } = useProjectFields()
  const slot = useFieldsSlot(chipsRef, setChips, projectId)
  if (!slot || !projectId) return null
  return createPortal(<FieldsSection chips={chips} setChips={setChips} />, slot)
}
