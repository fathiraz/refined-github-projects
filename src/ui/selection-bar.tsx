import { Button } from '@primer/react'
import { useLiveQuery } from '@tanstack/react-db'
import { useQuery } from '@tanstack/react-query'
import { type KeyboardEvent, useEffect, useMemo, useRef, useState } from 'react'
import {
  type Chip,
  type Step,
  chipOfOption,
  chipValue,
  diffLine,
  filterFields,
  filterOptions,
  isTyped,
} from '@/lib/command-bar'
import { fieldCollection, persistFields } from '@/lib/field-cache'
import { UPDATE_ITEM_FIELD, fetchProject, type ProjectField } from '@/lib/github'
import {
  contextFromUrl,
  groupHeaderRows,
  groupItemIds,
  groupLabel,
  itemIdOf,
  projectRows,
} from '@/lib/project-table-dom'
import { scopeSummary } from '@/lib/selection-scope'
import { selection, useSelection } from '@/lib/selection-store'
import { enqueueWrites } from '@/lib/write-queue'
import { ACTIONS, BusyFlash, PALETTE_ID, Palette, optionDomId } from '@/ui/palette'

/** The bar's own view of "whichever step's rows are on screen" — mirrors
 *  Palette's root/field-options render exactly (same filters, same order),
 *  so the arrow keys track the same list the mouse does, keyed the same way
 *  `optionDomId` is. */
type Row =
  | { key: string; kind: 'field'; field: ProjectField }
  | { key: string; kind: 'action'; action: (typeof ACTIONS)[number] }
  | { key: string; kind: 'option'; field: ProjectField; option: { id: string; name: string } }

export function SelectionBar() {
  const selected = useSelection()
  const [chips, setChips] = useState<Chip[]>([])
  const [query, setQuery] = useState('')
  const [step, setStep] = useState<Step | null>(null)
  const [active, setActive] = useState(0)
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const focusInput = () => inputRef.current?.focus()
  const ctx = contextFromUrl(location.href)

  const { data } = useQuery({
    queryKey: ['fields', ctx?.login, ctx?.number],
    enabled: ctx !== null,
    queryFn: async () => {
      const res = await fetchProject(ctx!.login, ctx!.number, ctx!.isOrg)
      await persistFields(res.fields)
      return res
    },
  })

  const { data: cached } = useLiveQuery((q) => q.from({ f: fieldCollection }))

  // ⌘K is only ours while a selection is live — with nothing ticked the bar
  // isn't on screen and GitHub keeps its own palette.
  useEffect(() => {
    if (selected.size === 0) return
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== 'k') return
      e.preventDefault()
      inputRef.current?.focus()
      setStep((s) => s ?? { kind: 'root' })
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [selected.size])

  const items = useMemo(() => data?.items ?? [], [data])
  const byNumber = useMemo(() => new Map(items.map((i) => [String(i.number), i])), [items])

  // Resets the per-step scratch state (query, highlighted row, typed-value
  // draft) and hands focus back to the bar's own input — except into a typed
  // field, whose own `<TextInput autoFocus>` should keep it. Called at every
  // transition instead of a `useEffect` reacting to `step` changing.
  function goTo(next: Step | null) {
    setQuery('')
    setActive(0)
    setDraft('')
    setBusy(false)
    setStep(next)
    if (next && !(next.kind === 'field' && isTyped(next.field))) focusInput()
  }

  if (selected.size === 0) return null

  const fields: ProjectField[] = data?.fields ?? cached ?? []

  function rowsFor(s: Step): Row[] {
    if (s.kind === 'root') {
      const fieldRows: Row[] = filterFields(fields, query, chips).map((field) => ({
        key: field.id,
        kind: 'field',
        field,
      }))
      const actionRows: Row[] = ACTIONS.filter((a) =>
        a.label.toLowerCase().includes(query.toLowerCase()),
      ).map((action) => ({ key: action.kind, kind: 'action', action }))
      return [...fieldRows, ...actionRows]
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

  function addChip(chip: Chip) {
    setChips((prev) => [...prev, chip])
  }

  function commit(row: Row) {
    if (row.kind === 'field') goTo({ kind: 'field', field: row.field })
    else if (row.kind === 'action') goTo({ kind: row.action.kind })
    else {
      addChip(chipOfOption(row.field, row.option))
      goTo({ kind: 'root' })
    }
  }

  function apply() {
    if (!data || chips.length === 0) return
    const started = enqueueWrites(
      [...selected].flatMap((n) => {
        const item = byNumber.get(n)
        if (!item) return []
        return chips.map((c) => ({
          query: UPDATE_ITEM_FIELD,
          variables: {
            project: data.projectId,
            item: item.itemId,
            field: c.fieldId,
            value: chipValue(c),
          },
          label: item.title,
        }))
      }),
    )
    if (!started) {
      setBusy(true)
      return
    }
    setChips([])
    goTo(null)
    selection.clear()
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      if (!step) {
        goTo({ kind: 'root' })
        return
      }
      setActive((a) => Math.min(a + 1, rows.length - 1))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setActive((a) => Math.max(a - 1, 0))
    } else if (e.key === 'Enter') {
      e.preventDefault()
      if (step && rows[active]) commit(rows[active])
      else apply()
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
  const projectIds = items.map((i) => String(i.number))
  const { scope, escalate } = scopeSummary({ selected, groups, loadedIds, projectIds })

  return (
    <div className="rgp-bar">
      {step ? (
        <Palette
          step={step}
          setStep={setStep}
          query={query}
          setQuery={setQuery}
          fields={fields}
          items={items}
          projectId={data?.projectId}
          selected={selected}
          chips={chips}
          addChip={addChip}
          close={() => goTo(null)}
          active={active}
          setActive={setActive}
          draft={draft}
          setDraft={setDraft}
          focusInput={focusInput}
          busy={busy}
          setBusy={setBusy}
        />
      ) : null}

      <div className="rgp-bar-row">
        <span className="rgp-bar-count">{selected.size}</span>
        <span className="rgp-bar-selected">selected</span>
        <span className="rgp-bar-divider" />

        <div className="rgp-bar-field">
          {chips.map((c) => (
            <span key={c.fieldId} className="rgp-chip">
              <span className="rgp-chip-field">{c.fieldName}</span>
              <span>{c.display}</span>
              <button
                type="button"
                className="rgp-chip-x"
                aria-label={`Remove ${c.fieldName}`}
                onClick={() => setChips(chips.filter((x) => x.fieldId !== c.fieldId))}
              >
                ×
              </button>
            </span>
          ))}
          <input
            ref={inputRef}
            type="text"
            className="rgp-bar-input"
            value={query}
            role="combobox"
            aria-label="Add a field"
            aria-expanded={step !== null}
            aria-controls={PALETTE_ID}
            aria-activedescendant={step && rows[active] ? optionDomId(rows[active].key) : undefined}
            placeholder={
              chips.length === 0 ? 'Type a field or value, or press ⌘K' : 'Add another field'
            }
            onChange={(e) => {
              setQuery(e.target.value)
              setStep((s) => s ?? { kind: 'root' })
              setActive(0)
            }}
            onFocus={() => setStep((s) => s ?? { kind: 'root' })}
            onKeyDown={onKeyDown}
          />
        </div>

        <Button size="small" onClick={() => goTo({ kind: 'mark' })}>
          Mark ▾
        </Button>
        <Button
          size="small"
          variant="invisible"
          aria-label="More actions"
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
          <Button size="small" variant="primary" disabled={!data} onClick={apply}>
            Apply ⏎
          </Button>
        </div>
      ) : null}
    </div>
  )
}
