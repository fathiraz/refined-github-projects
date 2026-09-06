import { Button } from '@primer/react'
import { useLiveQuery } from '@tanstack/react-db'
import { useQuery } from '@tanstack/react-query'
import { type KeyboardEvent, useEffect, useRef, useState } from 'react'
import {
  type Chip,
  chipValue,
  diffLine,
  filterSuggestions,
  isSettable,
  type Suggestion,
  suggestionsOf,
} from '@/lib/command-bar'
import { fieldCollection, persistFields } from '@/lib/field-cache'
import { fetchProjectFields, type ProjectField } from '@/lib/github'
import {
  contextFromUrl,
  groupHeaderRows,
  groupItemIds,
  groupLabel,
  itemIdOf,
  projectRows,
  rowTitles,
} from '@/lib/project-table-dom'
import { scopeSummary } from '@/lib/selection-scope'
import { selection, useSelection } from '@/lib/selection-store'
import { enqueueWrites } from '@/lib/write-queue'

const PALETTE_ID = 'rgp-bar-listbox'

/** Same key each option's `<button>` already renders with, so `aria-activedescendant`
 *  and the option's own `id` always agree on which DOM node is "active". */
function optionDomId(s: Suggestion): string {
  return `rgp-bar-option-${s.fieldId}:${s.optionId ?? 'none'}`
}

export function SelectionBar() {
  const selected = useSelection()
  const [chips, setChips] = useState<Chip[]>([])
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const ctx = contextFromUrl(location.href)

  const { data } = useQuery({
    queryKey: ['fields', ctx?.login, ctx?.number],
    enabled: ctx !== null,
    queryFn: async () => {
      const res = await fetchProjectFields(ctx!.login, ctx!.number, ctx!.isOrg)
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
      setOpen(true)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [selected.size])

  if (selected.size === 0) return null

  const fields: ProjectField[] = data?.fields ?? cached ?? []
  const matches = filterSuggestions(suggestionsOf(fields), query, chips)

  function commit(s: Suggestion) {
    if (!isSettable(s)) return
    setChips([...chips, s])
    setQuery('')
    setActive(0)
    inputRef.current?.focus()
  }

  function apply() {
    if (!data || chips.length === 0) return
    const titles = rowTitles()
    enqueueWrites(
      [...selected].flatMap((issueNumber) => {
        const itemId = data.itemIds.get(Number(issueNumber))
        if (!itemId) return []
        return chips.map((c) => ({
          projectId: data.projectId,
          itemId,
          fieldId: c.fieldId,
          value: chipValue(c),
          label: titles.get(issueNumber) ?? `#${issueNumber}`,
        }))
      }),
    )
    setChips([])
    setQuery('')
    setOpen(false)
    selection.clear()
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setOpen(true)
      setActive(Math.min(active + 1, matches.length - 1))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setActive(Math.max(active - 1, 0))
    } else if (e.key === 'Enter') {
      e.preventDefault()
      if (open && matches[active]) commit(matches[active])
      else apply()
    } else if (e.key === 'Backspace' && query === '' && chips.length > 0) {
      setChips(chips.slice(0, -1))
    } else if (e.key === 'Escape') {
      // Esc closes the palette before it gives up the selection — losing 40
      // ticked rows to a stray keypress is the worse failure.
      e.preventDefault()
      if (open && matches.length > 0) setOpen(false)
      else selection.clear()
    }
  }

  const groups = groupHeaderRows().map((h) => ({ label: groupLabel(h), ids: groupItemIds(h) }))
  const loadedIds = projectRows()
    .map(itemIdOf)
    .filter((id): id is string => id !== null)
  const projectIds = data ? [...data.itemIds.keys()].map(String) : []
  const { scope, escalate } = scopeSummary({ selected, groups, loadedIds, projectIds })

  return (
    <div className="rgp-bar">
      {open && matches.length > 0 ? (
        <div id={PALETTE_ID} className="rgp-bar-palette" role="listbox" aria-label="Project fields">
          <div className="rgp-bar-heading">{query ? `${matches.length} matches` : 'Set a field'}</div>
          {matches.map((s, i) => (
            <button
              key={`${s.fieldId}:${s.optionId ?? 'none'}`}
              id={optionDomId(s)}
              type="button"
              role="option"
              aria-selected={i === active}
              aria-disabled={s.optionId === null}
              tabIndex={-1}
              className="rgp-bar-option"
              onMouseDown={(e) => e.preventDefault()}
              onMouseEnter={() => setActive(i)}
              onClick={() => commit(s)}
            >
              <span>{s.optionName ?? s.fieldName}</span>
              <span className="rgp-bar-option-hint">
                {s.optionId === null ? 'not editable yet' : s.fieldName}
              </span>
            </button>
          ))}
        </div>
      ) : null}

      <div className="rgp-bar-row">
        <span className="rgp-bar-count">{selected.size}</span>
        <span className="rgp-bar-selected">selected</span>
        <span className="rgp-bar-divider" />

        <div className="rgp-bar-field">
          {chips.map((c) => (
            <span key={c.fieldId} className="rgp-chip">
              <span className="rgp-chip-field">{c.fieldName}</span>
              <span>{c.optionName}</span>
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
            aria-expanded={open}
            aria-controls={PALETTE_ID}
            aria-activedescendant={
              open && matches[active] ? optionDomId(matches[active]) : undefined
            }
            placeholder={
              chips.length === 0 ? 'Type a field or value, or press ⌘K' : 'Add another field'
            }
            onChange={(e) => {
              setQuery(e.target.value)
              setOpen(true)
              setActive(0)
            }}
            onFocus={() => setOpen(true)}
            onKeyDown={onKeyDown}
          />
        </div>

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
