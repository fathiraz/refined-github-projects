import type { ProjectField } from '@/lib/github'

/** Where the palette is. `root` lists fields plus the two action rows; every
 *  other step is one drill-down deep, so `Esc`/back is always one hop home. */
export type Step =
  | { kind: 'root' }
  | { kind: 'field'; field: ProjectField }
  | { kind: 'mark' }
  | { kind: 'lock' }
  | { kind: 'rename' }
  | { kind: 'reorder' }
  | { kind: 'target'; action: 'before' | 'after' }

/** A resolved edit waiting on Apply. `optionId` is null for text, number and
 *  date fields, where `display` *is* the value being written. */
export interface Chip {
  fieldId: string
  fieldName: string
  dataType: string
  optionId: string | null
  display: string
}

/** A field the user types into rather than picks from. */
export function isTyped(f: ProjectField): boolean {
  return ['TEXT', 'NUMBER', 'DATE'].includes(f.dataType)
}

/** Every whitespace-separated term has to land in the field's name, so "st"
 *  finds Status. One chip per field, so a field already set drops out, and a
 *  field with neither options nor a typed editor never renders — it would be a
 *  dead row. */
export function filterFields(
  fields: readonly ProjectField[],
  query: string,
  chips: readonly Chip[],
): ProjectField[] {
  const taken = new Set(chips.map((c) => c.fieldId))
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean)
  return fields.filter(
    (f) =>
      (isTyped(f) || f.options.length > 0) &&
      !taken.has(f.id) &&
      terms.every((t) => f.name.toLowerCase().includes(t)),
  )
}

export function filterOptions(
  options: readonly { id: string; name: string }[],
  query: string,
): { id: string; name: string }[] {
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean)
  return options.filter((o) => terms.every((t) => o.name.toLowerCase().includes(t)))
}

export function chipOfOption(f: ProjectField, o: { id: string; name: string }): Chip {
  return { fieldId: f.id, fieldName: f.name, dataType: f.dataType, optionId: o.id, display: o.name }
}

export function chipOfValue(f: ProjectField, value: string): Chip {
  return { fieldId: f.id, fieldName: f.name, dataType: f.dataType, optionId: null, display: value }
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/

/** Gate on the value the user typed before it can become a chip — a NaN or a
 *  `06/09/2026` only fails once it's already 40 mutations into the queue. */
export function parseValue(f: ProjectField, raw: string): boolean {
  const value = raw.trim()
  if (value === '') return false
  if (f.dataType === 'NUMBER') return Number.isFinite(Number(value))
  if (f.dataType === 'DATE') return ISO_DATE.test(value) && !Number.isNaN(Date.parse(value))
  return true
}

/** Each data type takes its own key on `ProjectV2FieldValue`. */
export function chipValue(chip: Chip): Record<string, unknown> {
  switch (chip.dataType) {
    case 'ITERATION':
      return { iterationId: chip.optionId }
    case 'TEXT':
      return { text: chip.display }
    case 'NUMBER':
      return { number: Number(chip.display) }
    case 'DATE':
      return { date: chip.display }
    default:
      return { singleSelectOptionId: chip.optionId }
  }
}

export function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? '' : 's'}`
}

/** The line the Apply row reads: what changes, to how many rows, at what cost. */
export function diffLine(chips: readonly Chip[], items: number): string {
  if (chips.length === 0) return ''
  const edits = chips.map((c) => `${c.fieldName} → ${c.display}`).join(', ')
  return `${edits} on ${plural(items, 'item')} · ${plural(chips.length * items, 'write')}`
}
