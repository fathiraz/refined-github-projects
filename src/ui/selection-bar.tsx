import { Button, Flash } from '@primer/react'
import {
  type KeyboardEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { chordFor } from '@/lib/chords'
import {
  type Chip,
  type Step,
  PALETTE_ID,
  chipOfOption,
  diffLine,
  filterOptions,
  isTyped,
  optionDomId,
  plural,
} from '@/lib/command-bar'
import { focusAddItem } from '@/lib/create-issue-dom'
import { REPO_SCOPED, distinctRepos, editorOf, pushRecent, tasksForChip } from '@/lib/field-kinds'
import type { ProjectField } from '@/lib/github'
import { isTypingTarget } from '@/lib/keyboard'
import { palette, usePaletteStep } from '@/lib/palette-store'
import {
  groupHeaderRows,
  groupItemIds,
  groupLabel,
  itemIdOf,
  itemKey,
  projectKey,
  projectRows,
} from '@/lib/project-table-dom'
import { scopeSummary } from '@/lib/selection-scope'
import { selection, useSelection } from '@/lib/selection-store'
import { useProjectFields } from '@/lib/use-project-fields'
import { enqueueWrites } from '@/lib/write-queue'
import { DuplicateDialog } from '@/ui/duplicate-dialog'
import { FieldChipRow } from '@/ui/field-chip-row'
import { RepoScopeWarning } from '@/ui/field-editor'
import { ACTIONS, BusyFlash, Palette, paletteRows } from '@/ui/palette'
import { TokenNudge, useTokenGate } from '@/ui/token-nudge'

/** The bar's own view of "whichever step's rows are on screen" — mirrors
 *  Palette's root/field-options render exactly (same filters, same order),
 *  so the arrow keys track the same list the mouse does, keyed the same way
 *  `optionDomId` is. */
type Row =
  | { key: string; kind: 'field'; field: ProjectField }
  | { key: string; kind: 'action'; action: (typeof ACTIONS)[number] }
  | { key: string; kind: 'option'; field: ProjectField; option: { id: string; name: string } }

// Mark, Reorder and Custom position draw their own option rows: the bar reads those off the
// palette, so the arrow keys, the active descendant and Enter track what is on screen.
const OWN_ROWS: readonly Step['kind'][] = ['mark', 'reorder', 'target']
const OWN_ROW_SELECTOR = '.rgp-palette [role="option"]'

export function SelectionBar() {
  const selected = useSelection()
  const [chips, setChips] = useState<Chip[]>([])
  const [query, setQuery] = useState('')
  const step = usePaletteStep()
  // The step this bar last set itself. A different one came from outside (the Sprint button).
  const ownStep = useRef<Step | null>(null)
  const [active, setActive] = useState(0)
  const [busy, setBusy] = useState(false)
  // What the "nothing to change" warning was raised for: it shows only while both still hold.
  const [nothing, setNothing] = useState<{ chips: Chip[]; selected: ReadonlySet<string> } | null>(null)
  const [recent, setRecent] = useState<readonly string[]>([])
  const inputRef = useRef<HTMLInputElement | null>(null)
  // At zero selection the input only mounts once a step opens it (⌘K): focus waits for it.
  const focusPending = useRef(false)
  const focusInput = () => {
    if (inputRef.current) inputRef.current.focus()
    else focusPending.current = true
  }
  const setInput = useCallback((el: HTMLInputElement | null) => {
    inputRef.current = el
    if (el && focusPending.current) {
      focusPending.current = false
      el.focus()
    }
  }, [])
  const { projectId, fields, fieldsTruncated, items: allItems } = useProjectFields()
  const gate = useTokenGate()

  // GitHub opens another project without a reload; the selection store drops the selection
  // (and re-renders this bar). Staged chips and an open step belong to the old project too.
  const project = projectKey(location.href)
  const lastProject = useRef(project)
  useEffect(() => {
    if (project === lastProject.current) return
    lastProject.current = project
    setChips([])
    palette.set(null)
  }, [project])

  // ⌘K opens the palette even with nothing selected — New issue is reachable
  // at zero selection, and chordFor already returns null for chords that need
  // a selection they don't have. With no usable token no chord opens a flow.
  // Capture phase, so a chord that fires is stopped before GitHub's own ⌘K search sees it; and
  // while the user types in a field of the page (an issue body, where ⌘K is "insert link") no
  // chord fires at all. Our own bar and overlays are the exception: combos still fire there.
  useEffect(() => {
    if (gate !== 'ok') return
    const onKey = (e: globalThis.KeyboardEvent) => {
      const typing = isTypingTarget(e.target)
      if (typing && !(e.target as Element).closest('.rgp-bar, .rgp-portal-root')) return
      const next = chordFor(
        {
          key: e.key,
          metaKey: e.metaKey,
          ctrlKey: e.ctrlKey,
          shiftKey: e.shiftKey,
          altKey: e.altKey,
          inInput: typing,
        },
        selected.size,
      )
      if (!next) return
      e.preventDefault()
      e.stopImmediatePropagation()
      goTo(next)
    }
    document.addEventListener('keydown', onKey, true)
    return () => document.removeEventListener('keydown', onKey, true)
  }, [selected.size, gate])

  const items = allItems
  const byKey = useMemo(() => new Map(items.map((i) => [itemKey(i), i])), [items])

  // Opens, closes or moves the palette, remembering that the bar did it.
  function setStep(next: Step | null) {
    ownStep.current = next
    palette.set(next)
  }

  // A step set from outside, like the Sprint button's, opens as a row pick does: the same reset and
  // focus. It runs after render because at zero selection the input only exists once a step is open.
  useEffect(() => {
    if (step !== ownStep.current) goTo(step)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step])

  // A press outside the bar, its overlays and the Sprint button closes the palette; the selection stays.
  // `palette.set(null)` is enough: the effect above runs `goTo` for a step set from outside.
  useEffect(() => {
    if (!step || step.kind === 'duplicate') return
    const onDown = (e: Event) => {
      if (!(e.target as Element | null)?.closest?.('.rgp-bar, .rgp-portal-root, .rgp-slot-sprint'))
        palette.set(null)
    }
    document.addEventListener('pointerdown', onDown, true)
    return () => document.removeEventListener('pointerdown', onDown, true)
  }, [step])

  // No step stays armed while the token nudge shows: one opened from outside (the Sprint button)
  // would otherwise pop open once a token exists. Declared after the effect above, so it wins.
  useEffect(() => {
    if (gate !== 'ok' && step) palette.set(null)
  }, [gate, step])

  // Resets the per-step scratch state (query, highlighted row, busy flag)
  // and hands focus back to the bar's own input — except into a typed
  // field, whose own `<TextInput autoFocus>` should keep it. Called at every
  // transition instead of a `useEffect` reacting to `step` changing.
  function goTo(next: Step | null) {
    focusPending.current = false
    setQuery('')
    setActive(0)
    setBusy(false)
    setNothing(null)
    setStep(next)
    // The dialog manages its own focus (Primer's Dialog auto-focuses on
    // mount). Focusing the bar's input here would make it the trap's
    // return-focus target — closing the dialog would then land focus back on
    // this input, whose own onFocus reopens the palette right behind it.
    if (next && next.kind !== 'duplicate' && !(next.kind === 'field' && isTyped(next.field)))
      focusInput()
  }

  // The active descendant of a step that draws its own rows is read off the DOM after commit,
  // so it never names a row of the step just left. React skips the update when it is unchanged.
  const [ownActiveId, setOwnActiveId] = useState<string | undefined>()
  useLayoutEffect(() => {
    setOwnActiveId(
      step && OWN_ROWS.includes(step.kind)
        ? document.querySelectorAll<HTMLElement>(OWN_ROW_SELECTOR)[active]?.id
        : undefined,
    )
  })

  if (gate !== 'ok') return <TokenNudge gate={gate} />

  // Zero selection still renders once the palette is open — `step` already
  // tracks that, so there is no need for a second "is it open" boolean.
  if (selected.size === 0 && step === null) return null

  const selectedItems = items.filter((i) => selected.has(itemKey(i)))
  // A pull request is skipped when a staged chip yields no write for it (an issue-only edit).
  const skipped = selectedItems.filter((i) => i.typename !== 'Issue' && chips.some((c) => tasksForChip(c, i, '').length === 0)).length
  // A label, assignee or issue type id belongs to one repository: the selection may have grown
  // past it since the chip was staged, and repo A's id must never reach a repo B issue.
  const repoCount = distinctRepos(selectedItems).length
  const repoScoped =
    repoCount > 1
      ? chips.find((c) =>
          REPO_SCOPED.includes(editorOf({ id: c.fieldId, name: c.fieldName, dataType: c.dataType, options: [] })),
        )
      : undefined

  function rowsFor(s: Step): Row[] {
    if (s.kind === 'root') {
      // Mirrors palette.tsx's rootBody exactly — same sectioned, count-gated
      // list — so the arrow keys and the mouse always index the same row.
      return paletteRows(fields, query, chips, selected.size, recent).map((row) =>
        row.kind === 'field'
          ? { key: row.field.id, kind: 'field', field: row.field }
          : { key: row.action.kind, kind: 'action', action: row.action },
      )
    }
    if (s.kind === 'field' && !isTyped(s.field)) {
      return filterOptions(s.field.options, query).map((option) => ({
        key: option.id,
        kind: 'option',
        field: s.field,
        option,
      }))
    }
    return []
  }

  const rows = step ? rowsFor(step) : []
  const ownRows = () =>
    step && OWN_ROWS.includes(step.kind)
      ? [...document.querySelectorAll<HTMLElement>(OWN_ROW_SELECTOR)]
      : []
  const rowCount = () => rows.length || ownRows().length
  const activeId = step && rows[active] ? optionDomId(rows[active].key) : ownActiveId

  function addChip(chip: Chip) {
    setChips((prev) => [...prev, chip])
  }

  function commit(row: Row) {
    if (row.kind === 'field') goTo({ kind: 'field', field: row.field })
    else if (row.kind === 'action') {
      if (row.action.kind === 'create') {
        focusAddItem()
        goTo(null)
      } else goTo({ kind: row.action.kind })
    } else {
      addChip(chipOfOption(row.field, row.option))
      goTo({ kind: 'root' })
    }
  }

  function apply() {
    if (!projectId || chips.length === 0 || repoScoped) return
    const tasks = [...selected].flatMap((k) => {
      const item = byKey.get(k)
      return item ? chips.flatMap((c) => tasksForChip(c, item, projectId)) : []
    })
    // An issue-only field on pull requests alone writes nothing: say so, keep the chips.
    if (tasks.length === 0) {
      setNothing({ chips, selected })
      return
    }
    const started = enqueueWrites(tasks)
    if (!started) {
      setBusy(true)
      return
    }
    setRecent(pushRecent(recent, chips.map((c) => c.fieldId)))
    setChips([])
    goTo(null)
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    // The key that confirms an IME candidate belongs to the composition.
    if (e.nativeEvent.isComposing) return
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      if (!step) {
        goTo({ kind: 'root' })
        return
      }
      setActive((a) => Math.max(0, Math.min(a + 1, rowCount() - 1)))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setActive((a) => Math.max(a - 1, 0))
    } else if (e.key === 'Enter') {
      e.preventDefault()
      if (step && rows[active]) commit(rows[active])
      else if (ownRows()[active]) ownRows()[active].click()
      // Only the palette-less bar and root apply. Another step's own controls
      // own Enter, and one with no rows (Export CSV) must not queue writes.
      else if (!step || step.kind === 'root') apply()
    } else if (e.key === 'Backspace' && query === '' && chips.length > 0) {
      setChips(chips.slice(0, -1))
    } else if (e.key === 'Escape') {
      // Esc closes the palette before it gives up the selection — losing 40
      // ticked rows to a stray keypress is the worse failure.
      e.preventDefault()
      if (step && step.kind !== 'root') goTo({ kind: 'root' })
      else if (step) goTo(null)
      else selection.clear()
    }
  }

  const groups = groupHeaderRows().map((h) => ({ label: groupLabel(h), ids: groupItemIds(h) }))
  const loadedIds = projectRows()
    .map(itemIdOf)
    .filter((id): id is string => id !== null)
  const projectIds = items.map(itemKey)
  const { scope, escalate } = scopeSummary({ selected, groups, loadedIds, projectIds })

  return (
    <div className="rgp-bar" role="toolbar" aria-label="Bulk actions">
      {step && step.kind !== 'duplicate' ? (
        <Palette
          step={step}
          setStep={setStep}
          query={query}
          setQuery={setQuery}
          fields={fields}
          fieldsTruncated={fieldsTruncated}
          items={items}
          projectId={projectId}
          selected={selected}
          chips={chips}
          recent={recent}
          addChip={addChip}
          close={() => goTo(null)}
          active={active}
          setActive={setActive}
          goTo={goTo}
          busy={busy}
          setBusy={setBusy}
        />
      ) : null}

      {/* Mockup 1e: one screen, not a panel stacked on the bar. The bar stays
          visible behind it and keeps the selection — Esc closes the dialog
          only, because Primer's focus trap means Esc never reaches the bar's
          own `onKeyDown`. */}
      {step?.kind === 'duplicate' ? (
        <DuplicateDialog
          item={selectedItems[0]}
          projectId={projectId}
          onClose={() => goTo(null)}
        />
      ) : null}

      <div className="rgp-bar-row">
        <span className="rgp-bar-count">{selected.size}</span>
        <span className="rgp-bar-selected">selected</span>
        <span className="rgp-bar-divider" />

        <div className="rgp-bar-field">
          <FieldChipRow chips={chips} setChips={setChips} fields={fields} items={selectedItems} />
          <input
            ref={setInput}
            type="text"
            className="rgp-bar-input"
            value={query}
            role="combobox"
            aria-label="Add a field"
            aria-expanded={step !== null}
            aria-controls={PALETTE_ID}
            aria-activedescendant={activeId}
            placeholder={
              chips.length === 0 ? 'Type a field or value, or press ⌘K' : 'Add another field'
            }
            onChange={(e) => {
              setQuery(e.target.value)
              setStep(palette.snapshot() ?? { kind: 'root' })
              setActive(0)
            }}
            onFocus={() => setStep(palette.snapshot() ?? { kind: 'root' })}
            onKeyDown={onKeyDown}
          />
        </div>

        <Button
          size="small"
          aria-keyshortcuts="M"
          aria-haspopup="dialog"
          aria-expanded={step?.kind === 'mark'}
          onClick={() => goTo({ kind: 'mark' })}
        >
          Mark ▾
        </Button>
        <Button
          size="small"
          variant="invisible"
          aria-label="More actions"
          aria-keyshortcuts="E"
          aria-haspopup="dialog"
          aria-expanded={step?.kind === 'root'}
          onClick={() => goTo({ kind: 'root' })}
        >
          …
        </Button>

        <kbd className="rgp-kbd">⌘K</kbd>
        <kbd className="rgp-kbd">Esc</kbd>
      </div>

      {scope || escalate ? (
        <div className="rgp-bar-row">
          {scope ? <span className="rgp-bar-scope">{scope}</span> : null}
          {escalate ? (
            <Button
              variant="invisible"
              size="small"
              onClick={() => selection.setMany(escalate, true)}
            >
              Select all {escalate.length} in this project
            </Button>
          ) : null}
        </div>
      ) : null}

      {/* Palette already renders its own BusyFlash while a step is open —
          this one covers Apply firing with the palette already closed. */}
      {busy && !step ? <BusyFlash /> : null}
      {nothing?.chips === chips && nothing.selected === selected ? (
        <Flash variant="warning">Nothing to change on the selected items.</Flash>
      ) : null}

      {repoScoped ? <RepoScopeWarning name={repoScoped.fieldName} repos={repoCount} /> : null}

      {skipped > 0 ? (
        <Flash>{plural(skipped, 'pull request')} in the selection will be skipped: issue-only edits apply to issues.</Flash>
      ) : null}

      {chips.length > 0 ? (
        <div className="rgp-bar-row">
          <span className="rgp-bar-diff">{diffLine(chips, selected.size)}</span>
          <Button
            size="small"
            variant="invisible"
            onClick={() => {
              setChips([])
              setQuery('')
            }}
          >
            Clear
          </Button>
          <Button size="small" variant="primary" disabled={!projectId} onClick={apply}>
            Apply ⏎
          </Button>
        </div>
      ) : null}
    </div>
  )
}
