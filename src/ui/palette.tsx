import { Button, TextInput } from '@primer/react'
import {
  CalendarIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  IterationsIcon,
  NumberIcon,
  PencilIcon,
  SingleSelectIcon,
  SortAscIcon,
  TypographyIcon,
} from '@primer/octicons-react'
import type { ReactNode } from 'react'
import { useEffect, useState } from 'react'
import {
  type Chip,
  chipOfOption,
  chipOfValue,
  type Step,
  filterFields,
  filterOptions,
  isTyped,
  parseValue,
} from '@/lib/command-bar'
import type { ProjectField, ProjectItem } from '@/lib/github'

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

/** `field` is excluded on purpose — that step is headed by the field's own
 *  name, so an entry here would never be read. */
const HEADINGS: Record<Exclude<Step['kind'], 'field'>, string> = {
  root: 'Set a field',
  mark: 'Mark',
  lock: 'Lock conversations',
  rename: 'Rename',
  reorder: 'Reorder',
  target: 'Custom position',
}

/** Rename and Reorder already have their own drill-down step — this is the
 *  Actions group at root that opens them. A second "…" panel listing the same
 *  two rows would be duplicate chrome, so the bar's `…` button opens root
 *  instead of a menu of its own. */
export const ACTIONS = [
  { kind: 'rename' as const, icon: PencilIcon, label: 'Rename titles' },
  { kind: 'reorder' as const, icon: SortAscIcon, label: 'Reorder items' },
]

export interface PaletteProps {
  step: Step
  setStep: (step: Step) => void
  query: string
  setQuery: (query: string) => void
  fields: ProjectField[]
  items: ProjectItem[]
  projectId: string | undefined
  selected: ReadonlySet<string>
  /** Chips already staged — `filterFields` reads this as its third argument so
   *  a field already set drops out of the root list. */
  chips: Chip[]
  addChip: (chip: Chip) => void
  /** Fully dismisses the palette. Root/field don't need it (they only ever go
   *  back to root); the mark/lock/rename/reorder bodies added in later tasks
   *  close through here once their own action lands. */
  close: () => void
  /** The highlighted row index. Owned by the bar, not the palette, so the
   *  bar's own `onKeyDown` can move it without an imperative ref — see
   *  selection-bar.tsx's `rowsFor`/`commit`. */
  active: number
  setActive: (i: number) => void
}

/** `dataType` maps to the closest existing octicon — the mockup's `◐ ↻ ⏱`
 *  glyphs are placeholders for exactly these. */
function FieldIcon({ dataType }: { dataType: string }) {
  switch (dataType) {
    case 'SINGLE_SELECT':
      return <SingleSelectIcon size={14} />
    case 'ITERATION':
      return <IterationsIcon size={14} />
    case 'NUMBER':
      return <NumberIcon size={14} />
    case 'DATE':
      return <CalendarIcon size={14} />
    default:
      return <TypographyIcon size={14} />
  }
}

/** Root: `filterFields` for "Project fields", then the Actions group — same
 *  row markup, filtered by the same query so typing `ren` reaches Rename.
 *  Both groups share one index range so the bar's arrow-key `active` tracks
 *  the row actually under the pointer. */
function rootBody(props: PaletteProps): ReactNode {
  const { fields, query, chips, active, setActive, setStep } = props
  const fieldMatches = filterFields(fields, query, chips)
  const actionMatches = ACTIONS.filter((a) => a.label.toLowerCase().includes(query.toLowerCase()))

  return (
    <div id={PALETTE_ID} className="rgp-palette-list" role="listbox" aria-label="Project fields">
      {fieldMatches.length > 0 ? <div className="rgp-palette-group">Project fields</div> : null}
      {fieldMatches.map((f, i) => (
        <button
          key={f.id}
          type="button"
          role="option"
          id={optionDomId(f.id)}
          aria-selected={i === active}
          className="rgp-palette-row"
          onMouseDown={(e) => e.preventDefault()}
          onMouseEnter={() => setActive(i)}
          onClick={() => setStep({ kind: 'field', field: f })}
        >
          <span className="rgp-palette-icon">
            <FieldIcon dataType={f.dataType} />
          </span>
          <span className="rgp-palette-label">{f.name}</span>
          <ChevronRightIcon size={12} className="rgp-palette-chevron" />
        </button>
      ))}
      {actionMatches.length > 0 ? <div className="rgp-palette-group">Actions</div> : null}
      {actionMatches.map((a, i) => {
        const Icon = a.icon
        const idx = fieldMatches.length + i
        return (
          <button
            key={a.kind}
            type="button"
            role="option"
            id={optionDomId(a.kind)}
            aria-selected={idx === active}
            className="rgp-palette-row"
            onMouseDown={(e) => e.preventDefault()}
            onMouseEnter={() => setActive(idx)}
            onClick={() => setStep({ kind: a.kind })}
          >
            <span className="rgp-palette-icon">
              <Icon size={14} />
            </span>
            <span className="rgp-palette-label">{a.label}</span>
          </button>
        )
      })}
    </div>
  )
}

/** Options field: click commits the chip and returns to root. */
function optionsFieldBody(props: PaletteProps, field: ProjectField): ReactNode {
  const { query, active, setActive, addChip, setStep } = props
  const matches = filterOptions(field.options, query)

  return (
    <div id={PALETTE_ID} className="rgp-palette-list" role="listbox" aria-label={field.name}>
      {matches.map((o, i) => (
        <button
          key={o.id}
          type="button"
          role="option"
          id={optionDomId(o.id)}
          aria-selected={i === active}
          className="rgp-palette-row"
          onMouseDown={(e) => e.preventDefault()}
          onMouseEnter={() => setActive(i)}
          onClick={() => {
            addChip(chipOfOption(field, o))
            setStep({ kind: 'root' })
          }}
        >
          <span className="rgp-palette-dot" />
          <span className="rgp-palette-label">{o.name}</span>
        </button>
      ))}
    </div>
  )
}

/** Typed field: an input plus a footer, because there is nothing to click.
 *  Per mockup 2d, the Cancel/Apply footer exists only on this step, and Apply
 *  stays disabled until the value is applicable. */
function typedFieldBody(
  props: PaletteProps,
  field: ProjectField,
  draft: string,
  setDraft: (v: string) => void,
): ReactNode {
  const { addChip, setStep } = props
  const ok = parseValue(field, draft)
  const commit = () => {
    addChip(chipOfValue(field, draft.trim()))
    setStep({ kind: 'root' })
  }

  return (
    <>
      <label className="rgp-palette-field">
        <span>{field.name}</span>
        <TextInput
          autoFocus
          type={field.dataType === 'NUMBER' ? 'number' : field.dataType === 'DATE' ? 'date' : 'text'}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && ok) commit()
          }}
        />
      </label>
      <div className="rgp-palette-foot">
        <Button size="small" variant="invisible" onClick={() => setStep({ kind: 'root' })}>
          Cancel
        </Button>
        <Button size="small" variant="primary" disabled={!ok} onClick={commit}>
          Apply
        </Button>
      </div>
    </>
  )
}

export function Palette(props: PaletteProps) {
  const { step } = props
  const heading = step.kind === 'field' ? step.field.name : HEADINGS[step.kind]
  const back = step.kind === 'root' ? null : () => props.setStep({ kind: 'root' })
  const [draft, setDraft] = useState('')
  useEffect(() => setDraft(''), [step])

  // Bodies for mark/lock/rename/reorder/target land in this same switch —
  // Tasks 8-10 add them, this task only wires root and field.
  function body(p: PaletteProps): ReactNode {
    switch (p.step.kind) {
      case 'root':
        return rootBody(p)
      case 'field':
        return isTyped(p.step.field)
          ? typedFieldBody(p, p.step.field, draft, setDraft)
          : optionsFieldBody(p, p.step.field)
      default:
        return null
    }
  }

  return (
    <div className={`rgp-palette rgp-palette-${step.kind}`} role="dialog" aria-label={heading}>
      <div className="rgp-palette-head">
        {back ? (
          <button type="button" className="rgp-palette-back" aria-label="Back" onClick={back}>
            <ChevronLeftIcon size={12} />
          </button>
        ) : null}
        <span className="rgp-palette-heading">{heading}</span>
      </div>
      {body(props)}
    </div>
  )
}
