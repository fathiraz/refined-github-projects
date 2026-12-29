import { Banner, Button, IconButton, VisuallyHidden } from '@primer/react'
import { TriangleDownIcon, XIcon } from '@primer/octicons-react'
import { useQuery } from '@tanstack/react-query'
import {
  type CSSProperties,
  type KeyboardEvent,
  type MouseEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import {
  type Chip,
  type Step,
  PALETTE_ID,
  chipOfOption,
  diffLine,
  filterOptions,
  isTyped,
  plural,
} from '@/lib/command-bar'
import {
  NATIVE_FIELDS,
  REPO_SCOPED,
  chipKey,
  distinctRepos,
  editorOf,
  pushRecent,
  tasksForChip,
} from '@/lib/field-kinds'
import type { ProjectField, ProjectItem } from '@/lib/github'
import { chordFor, isTypingTarget } from '@/lib/keyboard'
import { sendMessage } from '@/lib/messages'
import {
  backFrom,
  palette,
  sprintOverlay,
  usePaletteStep,
  useSprintOpen,
} from '@/lib/palette-store'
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
import { singleKeyShortcutsStorage } from '@/lib/storage'
import { useProjectFields } from '@/lib/use-project-fields'
import { tokenStatusQuery } from '@/lib/use-token'
import { enqueueWrites } from '@/lib/write-queue'
import { DuplicateDialog } from '@/ui/duplicate-dialog'
import { FieldEditor, RepoScopeWarning } from '@/ui/field-editor'
import { BusyNote, Palette, type PaletteRowSpec, paletteRows, selectRow } from '@/ui/palette'
import { SprintPanel } from '@/ui/sprint-step'

/** The bar's own view of "whichever step's rows are on screen" — mirrors
 *  Palette's root/field-options render exactly (same filters, same order),
 *  so the arrow keys track the same list the mouse does, keyed the same way
 *  `optionDomId` is. */
type Row =
  PaletteRowSpec | { kind: 'option'; field: ProjectField; option: { id: string; name: string } }

// Mark, Reorder and Custom position draw their own option rows: the bar reads those off the
// palette, so the arrow keys, the active descendant and Enter track what is on screen.
const OWN_ROWS: readonly Step['kind'][] = ['mark', 'reorder', 'target']
const BAR_ROWS: readonly Step['kind'][] = ['root', 'field', ...OWN_ROWS]
const ownRowEls = () => [...document.querySelectorAll<HTMLElement>('.rgp-palette [role="option"]')]

// Focus goes to the box of the row ticked last (a Set keeps insertion order), else the first box.
function focusRowBox(keys: ReadonlySet<string>) {
  const last = [...keys].at(-1)
  const boxes = [...document.querySelectorAll<HTMLElement>('.rgp-cb')]
  ;(boxes.find((b) => b.dataset.rgpKey === last) ?? boxes[0])?.focus()
}

type TokenGate = 'ok' | 'missing' | 'unreadable'

/** `missing` once the background says there is no token; `unreadable` after three failed first
 *  reads, 800 ms apart (a later refetch that fails keeps the last known state). Still loading
 *  counts as `ok`, so the nudge never flashes. A stale read refetches on focus, so saving a token
 *  on the setup tab clears the nudge when the user comes back. */
function useTokenGate(): TokenGate {
  const status = useQuery({ ...tokenStatusQuery, retry: 2, retryDelay: 800, staleTime: 0 })
  if (status.isError && status.data === undefined) return 'unreadable'
  return status.data === null ? 'missing' : 'ok'
}

function TokenNudge({ gate }: { gate: 'missing' | 'unreadable' }) {
  return (
    <div className="rgp-bar" role={gate === 'missing' ? 'status' : 'alert'}>
      {gate === 'missing' ? (
        <Banner
          variant="warning"
          className="rgp-bar-nudge"
          title="Add a GitHub token to use Refined GitHub Projects."
          primaryAction={
            <Button size="small" onClick={() => void sendMessage('openOptions', undefined)}>
              Add token
            </Button>
          }
        />
      ) : (
        <Banner
          variant="critical"
          className="rgp-bar-nudge"
          title="Could not verify GitHub access right now."
          description="Reload the page or reopen the extension."
        />
      )}
    </div>
  )
}

interface FieldChipRowProps {
  chips: Chip[]
  setChips: (chips: Chip[]) => void
  fields: readonly ProjectField[]
  items: readonly ProjectItem[]
  /** The selection has items the project has not resolved yet. */
  pending?: boolean
}

/** The chip strip, plus — when a chip is open — its `FieldEditor` mounted
 *  directly beneath the strip, inside the same container. Not a popover, not
 *  a second panel: this is the "click a chip, it unfolds in place" mechanism
 *  the command bar, duplicate and create-issue all share. */
function FieldChipRow(props: FieldChipRowProps) {
  const [open, setOpen] = useState<string | null>(null)
  const all = [...NATIVE_FIELDS, ...props.fields]
  const editing = props.chips.find((c) => chipKey(c) === open)
  const field = editing ? all.find((f) => f.id === editing.fieldId) : undefined

  return (
    <div className="rgp-chiprow">
      <div className="rgp-chips">
        {props.chips.map((c) => {
          const key = chipKey(c)
          return (
            <span key={key} className="rgp-chip" data-open={key === open || undefined}>
              <button
                type="button"
                className="rgp-chip-open"
                aria-expanded={key === open}
                onClick={() => setOpen(key === open ? null : key)}
              >
                {/* `c.color` is already a CSS colour — resolved by
                    `chipOfOption`. The neutral fallback lives in the
                    stylesheet, shared with `.rgp-palette-dot`. */}
                <span className="rgp-chip-dot" style={{ '--rgp-dot': c.color } as CSSProperties} />
                <span className="rgp-chip-field">{c.fieldName}</span>
                <span className="rgp-chip-value">
                  {c.mode === 'remove' ? '− ' : c.mode === 'add' ? '+ ' : ''}
                  {c.display}
                </span>
              </button>
              <button
                type="button"
                className="rgp-chip-x"
                aria-label={`Remove ${c.fieldName} ${c.display}`}
                onClick={() => {
                  props.setChips(props.chips.filter((x) => chipKey(x) !== key))
                  if (key === open) setOpen(null)
                }}
              >
                <XIcon size={12} />
              </button>
            </span>
          )
        })}
      </div>
      {editing && field ? (
        <div className="rgp-chip-unfold">
          <FieldEditor
            field={field}
            items={props.items}
            pending={props.pending}
            initial={editing}
            onCommit={(next) => {
              props.setChips(props.chips.map((x) => (chipKey(x) === open ? next : x)))
              setOpen(null)
            }}
            onCancel={() => setOpen(null)}
          />
        </div>
      ) : null}
    </div>
  )
}

export function SelectionBar() {
  const selected = useSelection()
  const [chips, setChips] = useState<Chip[]>([])
  const [query, setQuery] = useState('')
  const step = usePaletteStep()
  const sprintOpen = useSprintOpen()
  // The step this bar last set itself. A different one came from outside (the Sprint button).
  const ownStep = useRef<Step | null>(null)
  const [active, setActive] = useState(0)
  const [busy, setBusy] = useState(false)
  // What the "nothing to change" warning was raised for: it shows only while both still hold.
  const [nothing, setNothing] = useState<{ chips: Chip[]; selected: ReadonlySet<string> } | null>(
    null,
  )
  const [recent, setRecent] = useState<readonly string[]>([])
  const [singleKey, setSingleKey] = useState<boolean | null>(null)
  useEffect(() => {
    void singleKeyShortcutsStorage.getValue().then(setSingleKey)
    return singleKeyShortcutsStorage.watch(setSingleKey)
  }, [])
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

  // The control that opened the palette (a bar button, the Sprint button). Esc, Cancel and Apply
  // hand focus back to it, or to the input once it is gone; a press outside moves nothing.
  const opener = useRef<HTMLElement | null>(null)
  const quietClose = useRef(false)
  // The list a bar button narrowed root to (Edit fields, More). A step picked from it goes back to
  // it; a button, a chord or a close drops it, so a step opened any other way goes back to all.
  const narrowed = useRef<'fields' | 'actions' | undefined>(undefined)
  // Set while this bar puts focus back in its own input, whose onFocus would reopen the palette.
  const quietFocus = useRef(false)
  const noteOpener = () => {
    const el = document.activeElement
    if (el instanceof HTMLElement && el !== document.body && !el.closest('.rgp-bar'))
      opener.current = el
  }
  const closeQuietly = () => {
    if (!palette.snapshot()) return
    quietClose.current = true
    palette.set(null)
  }

  // The status line says the count, and "Selection cleared" once it drops to none.
  const [lastSize, setLastSize] = useState(selected.size)
  const [cleared, setCleared] = useState(false)
  if (lastSize !== selected.size) {
    setLastSize(selected.size)
    setCleared(selected.size === 0)
  }

  // GitHub opens another project without a reload; the selection store drops the selection
  // (and re-renders this bar). Staged chips and an open step belong to the old project too.
  const project = projectKey(location.href)
  const lastProject = useRef(project)
  useEffect(() => {
    if (project === lastProject.current) return
    lastProject.current = project
    setChips([])
    closeQuietly()
    sprintOverlay.set(false)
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
        singleKey === true,
      )
      if (!next) return
      e.preventDefault()
      e.stopImmediatePropagation()
      noteOpener()
      narrowed.current = undefined
      goTo(next)
    }
    document.addEventListener('keydown', onKey, true)
    return () => document.removeEventListener('keydown', onKey, true)
  }, [selected.size, gate, singleKey])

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
    if (step === ownStep.current) return
    if (step) noteOpener()
    // The Sprint button opens afresh; Esc on the page (keyboard.ts) sets root, and goes back as Back does.
    if (step?.kind !== 'root') narrowed.current = undefined
    goTo(step)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step])

  // A press outside the bar, its overlays and the Sprint button closes the palette; the selection stays.
  // `palette.set(null)` is enough: the effect above runs `goTo` for a step set from outside.
  useEffect(() => {
    if (!step || step.kind === 'duplicate') return
    const onDown = (e: Event) => {
      if (!(e.target as Element | null)?.closest?.('.rgp-bar, .rgp-portal-root, .rgp-slot-sprint'))
        closeQuietly()
    }
    document.addEventListener('pointerdown', onDown, true)
    return () => document.removeEventListener('pointerdown', onDown, true)
  }, [step])

  // No step or Sprint overlay stays armed while the token nudge shows: one opened from outside
  // would otherwise pop open once a token exists. Declared after the effect above, so it wins.
  useEffect(() => {
    if (gate !== 'ok') {
      if (step) closeQuietly()
      if (sprintOpen) sprintOverlay.set(false)
    }
  }, [gate, step, sprintOpen])

  // Resets the per-step scratch state (query, highlighted row, busy flag)
  // and hands focus back to the bar's own input — except into a typed
  // field, whose own `<TextInput autoFocus>` should keep it. Called at every
  // transition instead of a `useEffect` reacting to `step` changing.
  function goTo(next: Step | null) {
    const was = ownStep.current
    if (!next) narrowed.current = undefined
    else if (next.kind === 'root' && next.only) narrowed.current = next.only
    else if (next.kind === 'root' && was && was.kind !== 'root' && narrowed.current)
      next = { kind: 'root', only: narrowed.current }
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
    if (!next && was) returnFocus(was)
  }

  // Deep duplicate's dialog returns focus itself; a row that already moved focus out of the bar
  // (New issue focuses GitHub's add-item row) keeps it there.
  function returnFocus(was: Step) {
    // An opener gone, or disabled since (the selection emptied with its step open), is skipped.
    const kept =
      opener.current?.isConnected && !opener.current.matches(':disabled') ? opener.current : null
    const quiet = quietClose.current
    opener.current = null
    quietClose.current = false
    const now = document.activeElement
    if (quiet || was.kind === 'duplicate') return
    if (now instanceof HTMLElement && now !== document.body && !now.closest('.rgp-bar')) return
    // With nothing selected the bar goes with the step, its input too: a row box takes focus.
    if (!kept && selected.size === 0) return focusRowBox(selected)
    const to = kept ?? inputRef.current
    if (!to || to === now) return
    quietFocus.current = true
    to.focus()
    quietFocus.current = false
  }

  // A bar button opens its step and is where focus comes back to.
  function openFrom(e: MouseEvent<HTMLElement>, next: Step) {
    opener.current = e.currentTarget
    narrowed.current = undefined
    goTo(next)
  }

  // The active descendant names the highlighted option on screen, read after commit so it never
  // names a row of the step just left, and scrolls a newly highlighted row into the list's view
  // (a re-render that keeps the row leaves a list scrolled by wheel alone). Only steps whose rows
  // the bar's keys drive have one. `aria-controls` names the listbox, and `aria-expanded` is true,
  // only while it exists.
  const lastScrolled = useRef<HTMLElement | null>(null)
  useLayoutEffect(() => {
    const input = inputRef.current
    if (!input) return
    const row = step && BAR_ROWS.includes(step.kind) ? ownRowEls()[active] : undefined
    if (row?.id) {
      input.setAttribute('aria-activedescendant', row.id)
      if (row !== lastScrolled.current) row.scrollIntoView?.({ block: 'nearest' })
    } else input.removeAttribute('aria-activedescendant')
    lastScrolled.current = row ?? null
    const listed = document.getElementById(PALETTE_ID) !== null
    input.setAttribute('aria-expanded', String(listed))
    if (listed) input.setAttribute('aria-controls', PALETTE_ID)
    else input.removeAttribute('aria-controls')
  })

  // The queue card stacks above the bar by its height, which grows with each row it shows.
  const barRef = useRef<HTMLDivElement | null>(null)
  const showing = gate === 'ok' && (selected.size > 0 || step !== null)
  useLayoutEffect(() => {
    const bar = barRef.current
    if (!showing || !bar || typeof ResizeObserver === 'undefined') return
    const root = document.documentElement.style
    const observer = new ResizeObserver(([e]) =>
      root.setProperty('--rgp-bar-h', `${e.borderBoxSize[0].blockSize}px`),
    )
    observer.observe(bar)
    return () => {
      observer.disconnect()
      root.removeProperty('--rgp-bar-h')
    }
  }, [showing])

  // A write that drops the selection as its step closes (Close, Not planned, Lock) takes the bar
  // and the focus in it: focus goes where Clear selection puts it.
  const was = useRef({ selected, step })
  useLayoutEffect(() => {
    const before = was.current
    was.current = { selected, step }
    const dropped = before.selected.size > 0 && selected.size === 0
    if (before.step && !step && dropped && document.activeElement === document.body)
      focusRowBox(before.selected)
  }, [selected, step])

  // Mounted before its text changes, and kept in the same place when the bar or the token nudge
  // goes, so a screen reader hears the count and the clearing.
  const live = (
    <VisuallyHidden role="status">
      {selected.size > 0 ? `${selected.size} selected` : cleared ? 'Selection cleared' : ''}
    </VisuallyHidden>
  )

  if (gate !== 'ok')
    return (
      <>
        {live}
        <TokenNudge gate={gate} />
      </>
    )

  // Zero selection still renders once the palette is open — `step` already
  // tracks that, so there is no need for a second "is it open" boolean.
  if (selected.size === 0 && step === null)
    return (
      <>
        {live}
        <SprintPanel />
      </>
    )

  const selectedItems = items.filter((i) => selected.has(itemKey(i)))
  const pullRequestsOnly =
    selectedItems.length === selected.size &&
    selectedItems.every((i) => i.typename === 'PullRequest')
  // A pull request is skipped when a staged chip yields no write for it (an issue-only edit).
  const skipped = selectedItems.filter(
    (i) => i.typename !== 'Issue' && chips.some((c) => tasksForChip(c, i, '').length === 0),
  ).length
  // A label, assignee or issue type id belongs to one repository: the selection may have grown
  // past it since the chip was staged, and repo A's id must never reach a repo B issue.
  const repoCount = distinctRepos(selectedItems).length
  const repoScoped =
    repoCount > 1
      ? chips.find((c) =>
          REPO_SCOPED.includes(
            editorOf({ id: c.fieldId, name: c.fieldName, dataType: c.dataType, options: [] }),
          ),
        )
      : undefined

  function rowsFor(s: Step): Row[] {
    if (s.kind === 'root') {
      // Mirrors palette.tsx's rootBody exactly — same sectioned, count-gated
      // list — so the arrow keys and the mouse always index the same row.
      return paletteRows(fields, query, chips, selected.size, recent, s.only)
    }
    if (s.kind === 'field' && !isTyped(s.field)) {
      return filterOptions(s.field.options, query).map((option) => ({
        kind: 'option',
        field: s.field,
        option,
      }))
    }
    return []
  }

  const rows = step ? rowsFor(step) : []
  const ownRows = () => (step && OWN_ROWS.includes(step.kind) ? ownRowEls() : [])
  const rowCount = () => rows.length || ownRows().length

  function addChip(chip: Chip) {
    setChips((prev) => [...prev, chip])
  }

  function commit(row: Row) {
    if (row.kind === 'option') {
      addChip(chipOfOption(row.field, row.option))
      goTo({ kind: 'root' })
    } else selectRow(row, goTo, () => goTo(null))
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
    setRecent(
      pushRecent(
        recent,
        chips.map((c) => c.fieldId),
      ),
    )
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
      if (step) goTo(backFrom(step))
      else selection.clear()
    }
  }

  const groups = groupHeaderRows().map((h) => ({ label: groupLabel(h), ids: groupItemIds(h) }))
  const loadedIds = projectRows()
    .map(itemIdOf)
    .filter((id): id is string => id !== null)
  const projectIds = items.map(itemKey)
  const { scope, escalate } = scopeSummary({ selected, groups, loadedIds, projectIds })
  const searchingItems = step?.kind === 'target'
  const search = searchingItems ? 'Search items' : 'Search fields and actions'
  const isOpen = (s: Step) =>
    step?.kind === s.kind && (s.kind !== 'root' || (step.kind === 'root' && step.only === s.only))
  // At zero selection (⌘K) only More has rows: New issue. The others need a selection.
  const none = selected.size === 0
  const opens = (s: Step) => ({
    'aria-haspopup': 'dialog' as const,
    'aria-expanded': isOpen(s),
    onClick: (e: MouseEvent<HTMLElement>) => openFrom(e, s),
  })

  // Clearing drops the bar and any open step with it (quietly: its opener is going), so focus goes
  // to a row's box.
  function clearSelection() {
    closeQuietly()
    selection.clear()
    focusRowBox(selected)
  }

  return (
    <>
      {live}
      <SprintPanel />
      <div ref={barRef} className="rgp-bar" role="region" aria-label="Bulk edit">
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
            showSingleKey={singleKey !== false}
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
          <span className="rgp-bar-count">{selected.size} selected</span>
          <IconButton
            icon={XIcon}
            aria-label="Clear selection"
            size="small"
            variant="invisible"
            disabled={none}
            onClick={clearSelection}
          />
          <Button
            size="small"
            aria-keyshortcuts={singleKey !== false ? 'E' : undefined}
            disabled={none}
            {...opens({ kind: 'root', only: 'fields' })}
          >
            Edit fields
          </Button>
          <Button
            size="small"
            trailingVisual={TriangleDownIcon}
            aria-keyshortcuts={singleKey !== false ? 'M' : undefined}
            disabled={none}
            {...opens({ kind: 'mark' })}
          >
            Mark as
          </Button>
          <Button
            size="small"
            aria-keyshortcuts={singleKey !== false ? 'R' : undefined}
            disabled={none}
            {...opens({ kind: 'rename' })}
          >
            Rename
          </Button>
          <Button size="small" {...opens({ kind: 'root', only: 'actions' })}>
            More
          </Button>

          <div className="rgp-bar-field">
            <FieldChipRow
              chips={chips}
              setChips={setChips}
              fields={fields}
              items={selectedItems}
              pending={selectedItems.length < selected.size}
            />
            <input
              ref={setInput}
              type="text"
              className="rgp-bar-input"
              value={query}
              role="combobox"
              aria-label={search}
              placeholder={searchingItems ? 'Search items…' : search}
              onChange={(e) => {
                setQuery(e.target.value)
                setStep(palette.snapshot() ?? { kind: 'root' })
                setActive(0)
              }}
              onFocus={() => {
                if (!quietFocus.current) setStep(palette.snapshot() ?? { kind: 'root' })
              }}
              // Focus alone opens the palette; a click into the input that kept focus after Esc does too.
              onClick={() => setStep(palette.snapshot() ?? { kind: 'root' })}
              onKeyDown={onKeyDown}
            />
          </div>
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

        {/* Palette already renders its own BusyNote while a step is open —
          this one covers Apply firing with the palette already closed. */}
        {busy && !step ? <BusyNote /> : null}
        {nothing?.chips === chips && nothing.selected === selected ? (
          <p className="rgp-step-note">
            {pullRequestsOnly
              ? 'This change only works on issues. Select at least one issue.'
              : 'Nothing to change on the selected items.'}
          </p>
        ) : null}

        {repoScoped ? <RepoScopeWarning name={repoScoped.fieldName} repos={repoCount} /> : null}

        {skipped > 0 ? (
          <p className="rgp-step-note">
            {plural(skipped, 'pull request')} will be skipped. This change only works on issues.
          </p>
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
              Clear changes
            </Button>
            <Button size="small" variant="primary" disabled={!projectId} onClick={apply}>
              Apply to {plural(selected.size, 'item')}
            </Button>
          </div>
        ) : null}
      </div>
    </>
  )
}
