import { optionSwatch } from '@/lib/field-colors'
import { editorOf, isMulti } from '@/lib/field-kinds'
import type { FieldOption, ProjectField } from '@/lib/github'

/** Same id every row renders under, so `aria-activedescendant` on the bar's
 *  own input always agrees with whichever row is highlighted. Keyed on the
 *  row's own id — `f.id`, `a.kind` or `o.id` — since `Suggestion`, the type it
 *  used to destructure, is gone. */
export function optionDomId(key: string): string {
  return `rgp-bar-option-${key}`
}

/** The listbox id the bar's `aria-controls` points at — whichever of root's
 *  or the field step's own row list is on screen. */
export const PALETTE_ID = 'rgp-bar-listbox'

/** Where the palette is. `root` lists fields plus the two action rows; every
 *  other step is one drill-down deep, so `Esc`/back is always one hop home. */
export type Step =
  | { kind: 'root' }
  | { kind: 'field'; field: ProjectField }
  | { kind: 'mark' }
  | { kind: 'lock' }
  | { kind: 'rename' }
  | { kind: 'reorder' }
  | { kind: 'assign' }
  | { kind: 'target'; action: 'before' | 'after' }
  | { kind: 'duplicate' }
  | { kind: 'transfer' }
  | { kind: 'delete' }
  | { kind: 'export' }
  | { kind: 'sprint' }

/** A resolved edit waiting on Apply. `optionId` is null for text, number and
 *  date fields, where `display` *is* the value being written. */
export interface Chip {
  fieldId: string
  fieldName: string
  dataType: string
  optionId: string | null
  display: string
  /** Multi-value fields and Parent stage a direction, so `Labels + bug` and
   *  `Labels − wip` can sit in the bar at once. Single-valued fields omit it. */
  mode?: 'add' | 'remove'
  /** The swatch's resolved CSS colour — already through `optionSwatch`, so it
   *  is a Primer token for a project option and a `#rrggbb` for a label or
   *  issue type. Resolving at construction is why no consumer has to test
   *  which representation it holds. */
  color?: string
}

/** A field the user types into rather than picks from. */
export function isTyped(f: ProjectField): boolean {
  return ['TEXT', 'NUMBER', 'DATE'].includes(f.dataType)
}

/** Every whitespace-separated term has to land in the field's name, so "st"
 *  finds Status. A multi-value field can hold several chips at once, so only
 *  single-valued fields drop out once they're set. A field with no editor
 *  never renders — it would be a dead row. */
export function filterFields(
  fields: readonly ProjectField[],
  query: string,
  chips: readonly Chip[],
): ProjectField[] {
  const taken = new Set(chips.filter((c) => !isMulti(c.dataType)).map((c) => c.fieldId))
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean)
  return fields.filter(
    (f) =>
      editorOf(f) !== 'none' &&
      !taken.has(f.id) &&
      terms.every((t) => f.name.toLowerCase().includes(t)),
  )
}

export function filterOptions(options: readonly FieldOption[], query: string): FieldOption[] {
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean)
  return options.filter((o) => terms.every((t) => o.name.toLowerCase().includes(t)))
}

export function chipOfOption(f: ProjectField, o: FieldOption, mode?: Chip['mode']): Chip {
  return {
    fieldId: f.id,
    fieldName: f.name,
    dataType: f.dataType,
    optionId: o.id,
    display: o.name,
    // Resolved here, once, so the chip dot and the hovercard both just read it.
    color: o.color === undefined ? undefined : optionSwatch(o.color),
    mode,
  }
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

/** Each data type takes its own key on `ProjectV2FieldValue`. Lives in
 *  `field-kinds.ts` now — `filterFields` above needs `editorOf`/`isMulti` from
 *  that file, so importing `chipValue` back the other way would close an
 *  import cycle. Re-exported here since existing importers reach for it at
 *  this path. */
export { chipValue } from '@/lib/field-kinds'

export function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? '' : 's'}`
}

/** The line the Apply row reads: what changes, to how many rows, at what cost.
 *  ponytail: the write count over-counts when an issue-only field meets a
 *  selected pull request — the queue card's own total is authoritative. */
export function diffLine(chips: readonly Chip[], items: number): string {
  if (chips.length === 0) return ''
  const edits = chips
    .map((c) => `${c.fieldName} ${c.mode === 'add' ? '+' : c.mode === 'remove' ? '−' : '→'} ${c.display}`)
    .join(', ')
  return `${edits} on ${plural(items, 'item')} · ${plural(chips.length * items, 'write')}`
}
