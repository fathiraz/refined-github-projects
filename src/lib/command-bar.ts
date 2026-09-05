import type { ProjectField } from '@/lib/github'

/** One row in the palette. `optionId === null` means the field exists but has
 *  nothing selectable — text, number and date fields are listed so the user can
 *  see they were found, but they can't become a chip. */
export interface Suggestion {
  fieldId: string
  fieldName: string
  dataType: string
  optionId: string | null
  optionName: string | null
}

/** A suggestion that carries a value, so it can be applied. */
export type Chip = Suggestion & { optionId: string; optionName: string }

export function suggestionsOf(fields: readonly ProjectField[]): Suggestion[] {
  return fields.flatMap((f): Suggestion[] => {
    const base = { fieldId: f.id, fieldName: f.name, dataType: f.dataType }
    if (f.options.length === 0) return [{ ...base, optionId: null, optionName: null }]
    return f.options.map((o) => ({ ...base, optionId: o.id, optionName: o.name }))
  })
}

/** Every whitespace-separated term has to land somewhere in "field option", so
 *  "st prog" finds Status → In progress. One chip per field, so a field that's
 *  already set drops out. Read-only rows stay visible but sink to the bottom. */
export function filterSuggestions(
  all: readonly Suggestion[],
  query: string,
  chips: readonly Chip[],
): Suggestion[] {
  const taken = new Set(chips.map((c) => c.fieldId))
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean)
  const hits = all.filter((s) => {
    if (taken.has(s.fieldId)) return false
    const hay = `${s.fieldName} ${s.optionName ?? ''}`.toLowerCase()
    return terms.every((t) => hay.includes(t))
  })
  return [...hits.filter(isSettable), ...hits.filter((s) => !isSettable(s))]
}

/** A predicate rather than a converter, so callers narrow the suggestion they
 *  already hold instead of rebuilding it field by field. */
export function isSettable(s: Suggestion): s is Chip {
  return s.optionId !== null && s.optionName !== null
}

/** Iteration fields take their own value key. Everything a chip can hold is
 *  otherwise a single-select option. */
export function chipValue(chip: Chip): Record<string, unknown> {
  return chip.dataType === 'ITERATION'
    ? { iterationId: chip.optionId }
    : { singleSelectOptionId: chip.optionId }
}

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? '' : 's'}`
}

/** The line the Apply row reads: what changes, to how many rows, at what cost. */
export function diffLine(chips: readonly Chip[], items: number): string {
  if (chips.length === 0) return ''
  const edits = chips.map((c) => `${c.fieldName} → ${c.optionName}`).join(', ')
  return `${edits} on ${plural(items, 'item')} · ${plural(chips.length * items, 'write')}`
}
