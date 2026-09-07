import { Button, Flash, TextInput } from '@primer/react'
import {
  CalendarIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CopyIcon,
  type Icon,
  IterationsIcon,
  NumberIcon,
  PencilIcon,
  PlusIcon,
  SingleSelectIcon,
  SortAscIcon,
  TypographyIcon,
} from '@primer/octicons-react'
import { Fragment, type CSSProperties, type ReactNode } from 'react'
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
import { optionSwatch } from '@/lib/field-colors'
import { NATIVE_FIELDS, SECTIONS, type Section, hintOf, sectionOf } from '@/lib/field-kinds'
import type { ProjectField, ProjectItem } from '@/lib/github'
import { LockBody, markBody } from '@/ui/mark-step'
import { reorderBody, targetBody } from '@/ui/reorder-step'
import { RenameBody } from '@/ui/rename-step'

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
  create: 'New issue',
  duplicate: 'Deep duplicate',
}

export interface PaletteAction {
  kind: Extract<Step['kind'], 'create' | 'duplicate' | 'rename' | 'reorder'>
  icon: Icon
  label: string
  hint: string
  /** Chord letter, rendered in the row's own `<kbd>` (Task 6 Step 6). */
  kbd?: string
  /** Selection-count gate. `min` defaults to **1** — a verb needs something to
   *  act on — and `max` is unbounded unless set, so only the two rows with a
   *  real ceiling say anything. */
  min?: number
  max?: number
}

/** Rename, Reorder, Deep duplicate and New issue already have their own
 *  drill-down step — this is the Actions group at root that opens them. A
 *  second "…" panel listing the same rows would be duplicate chrome, so the
 *  bar's `…` button opens root instead of a menu of its own. */
export const ACTIONS: PaletteAction[] = [
  {
    kind: 'create',
    icon: PlusIcon,
    label: 'New issue',
    hint: 'Create an issue with project fields set',
    min: 0,
  },
  {
    kind: 'duplicate',
    icon: CopyIcon,
    label: 'Deep duplicate',
    hint: 'Copy one item with its fields and links',
    kbd: 'D',
    // Mockup 2i: "available only at a selection of one".
    max: 1,
  },
  {
    kind: 'rename',
    icon: PencilIcon,
    label: 'Rename titles',
    hint: 'Find, replace, prefix, suffix, template',
    kbd: 'R',
  },
  {
    kind: 'reorder',
    icon: SortAscIcon,
    label: 'Reorder items',
    hint: 'Top, bottom or a custom position',
    kbd: 'O',
  },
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
  /** The typed-value step's scratch input. Owned by the bar for the same
   *  reason `active` is: `goTo` (below) resets it at every transition — in
   *  both this file and selection-bar.tsx — instead of a `useEffect` reacting
   *  to `step` changing. */
  draft: string
  setDraft: (v: string) => void
  /** Refocuses the bar's own `<input>`. Every transition except into a typed
   *  field hands focus back to it. */
  focusInput: () => void
  /** Set once a `fire()`/`apply()` gets refused by `enqueueWrites` because a
   *  differently-named run is already live. One flag, owned by the bar like
   *  `active`/`draft`, shared by every step instead of each keeping its own. */
  busy: boolean
  setBusy: (busy: boolean) => void
}

/** Mockup 2i's own ceiling frame, verbatim — the one line every refused
 *  `fire()`/`apply()` shows, defined once so it can't drift between steps. */
export const BUSY_MESSAGE =
  'A run is already in progress. Wait for one to finish before starting another.'

export function BusyFlash() {
  return (
    <Flash variant="warning" className="rgp-busy">
      {BUSY_MESSAGE}
    </Flash>
  )
}

/** Resets the per-step scratch state (query, highlighted row, typed-value
 *  draft, the busy flag) and refocuses the bar's input, then commits the
 *  transition. This is what used to be a `useEffect(() => ..., [step])` —
 *  React's lint calls out setting state synchronously inside an effect, so
 *  the reset now runs inline at the point of the transition instead of
 *  reacting to it after the fact. selection-bar.tsx defines its own
 *  equivalent for the transitions it triggers directly (Mark, …, Escape,
 *  Enter, Apply). */
export function goTo(props: PaletteProps, next: Step): void {
  props.setQuery('')
  props.setActive(0)
  props.setDraft('')
  props.setBusy(false)
  props.setStep(next)
  if (!(next.kind === 'field' && isTyped(next.field))) props.focusInput()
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

/** Each row carries the heading it sits under, so `rootBody` can emit a group
 *  divider by comparing against the previous row instead of re-walking
 *  `SECTIONS` and slicing. `Actions` is a section like the other three. */
export type PaletteRowSpec =
  | { kind: 'field'; section: Section; field: ProjectField }
  | { kind: 'action'; section: 'Actions'; action: PaletteAction }

/** The flat, ordered root list. `rowsFor` in selection-bar.tsx returns this so
 *  the arrow keys and the mouse index the same array. */
export function paletteRows(
  fields: readonly ProjectField[],
  query: string,
  chips: readonly Chip[],
  count: number,
): PaletteRowSpec[] {
  const all = [...NATIVE_FIELDS, ...fields]
  const bySection = SECTIONS.flatMap((section) =>
    filterFields(
      all.filter((f) => sectionOf(f) === section),
      query,
      chips,
    ).map((field) => ({ kind: 'field' as const, section, field })),
  )
  const q = query.toLowerCase()
  const actions = ACTIONS.filter(
    (a) =>
      count >= (a.min ?? 1) &&
      count <= (a.max ?? Number.POSITIVE_INFINITY) &&
      a.label.toLowerCase().includes(q),
  ).map((action) => ({ kind: 'action' as const, section: 'Actions' as const, action }))
  // Fields need a selection to write to; at zero only the actions list.
  return count === 0 ? actions : [...bySection, ...actions]
}

interface RowProps {
  id: string
  index: number
  active: number
  setActive: (i: number) => void
  icon: ReactNode
  label: string
  hint?: string
  /** Chord letter. `.rgp-kbd` already exists in `style.css` for the `⌘K`/`Esc`
   *  hints — mockup 2e/2f/2g put the same treatment on action and mark rows. */
  kbd?: string
  /** Right-hand chevron on rows that drill down. */
  chevron?: boolean
  /** Reorder's three rows disable while the project query hasn't resolved. */
  disabled?: boolean
  onSelect: () => void
}

export function PaletteRow(p: RowProps) {
  return (
    <button
      type="button"
      role="option"
      id={optionDomId(p.id)}
      aria-selected={p.index === p.active}
      className="rgp-palette-row"
      disabled={p.disabled}
      onMouseDown={(e) => e.preventDefault()}
      onMouseEnter={() => p.setActive(p.index)}
      onClick={p.onSelect}
    >
      <span className="rgp-palette-icon">{p.icon}</span>
      <span className="rgp-palette-text">
        <span className="rgp-palette-label">{p.label}</span>
        {p.hint ? <span className="rgp-palette-hint">{p.hint}</span> : null}
      </span>
      {p.kbd ? <kbd className="rgp-kbd">{p.kbd}</kbd> : null}
      {p.chevron ? <ChevronRightIcon size={12} className="rgp-palette-chevron" /> : null}
    </button>
  )
}

/** Root: the four mockup 2d sections in order, each `filterFields`-filtered,
 *  then the Actions group gated by the selection count. One flat index range
 *  across every group is what lets the bar's arrow-key `active` track the row
 *  actually under the pointer. */
function rootBody(props: PaletteProps): ReactNode {
  const { fields, query, chips, active, setActive, selected } = props
  const rows = paletteRows(fields, query, chips, selected.size)

  return (
    <div id={PALETTE_ID} className="rgp-palette-list" role="listbox" aria-label="Project fields">
      {rows.map((row, i) => (
        <Fragment key={row.kind === 'field' ? row.field.id : row.action.kind}>
          {row.section === rows[i - 1]?.section ? null : (
            <div className="rgp-palette-group">{row.section}</div>
          )}
          <PaletteRow
            id={row.kind === 'field' ? row.field.id : row.action.kind}
            index={i}
            active={active}
            setActive={setActive}
            icon={
              row.kind === 'field' ? (
                <FieldIcon dataType={row.field.dataType} />
              ) : (
                <row.action.icon size={14} />
              )
            }
            label={row.kind === 'field' ? row.field.name : row.action.label}
            hint={row.kind === 'field' ? hintOf(row.field) : row.action.hint}
            kbd={row.kind === 'action' ? row.action.kbd : undefined}
            chevron={row.kind === 'field'}
            onSelect={() =>
              goTo(
                props,
                row.kind === 'field' ? { kind: 'field', field: row.field } : { kind: row.action.kind },
              )
            }
          />
        </Fragment>
      ))}
    </div>
  )
}

/** Options field: click commits the chip and returns to root. */
function optionsFieldBody(props: PaletteProps, field: ProjectField): ReactNode {
  const { query, active, setActive, addChip } = props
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
            goTo(props, { kind: 'root' })
          }}
        >
          <span
            className="rgp-palette-dot"
            style={{ '--rgp-dot': optionSwatch(o.color) } as CSSProperties}
          />
          <span className="rgp-palette-label">{o.name}</span>
        </button>
      ))}
    </div>
  )
}

/** Typed field: an input plus a footer, because there is nothing to click.
 *  Per mockup 2d, the Cancel/Apply footer exists only on this step, and Apply
 *  stays disabled until the value is applicable. */
function typedFieldBody(props: PaletteProps, field: ProjectField): ReactNode {
  const { addChip, draft, setDraft } = props
  const ok = parseValue(field, draft)
  const commit = () => {
    addChip(chipOfValue(field, draft.trim()))
    goTo(props, { kind: 'root' })
  }

  return (
    <>
      <label className="rgp-palette-field">
        <span>{field.name}</span>
        <TextInput
          autoFocus
          type={
            field.dataType === 'NUMBER' ? 'number' : field.dataType === 'DATE' ? 'date' : 'text'
          }
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && ok) commit()
          }}
        />
      </label>
      <div className="rgp-palette-foot">
        <Button size="small" variant="invisible" onClick={() => goTo(props, { kind: 'root' })}>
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
  const back = step.kind === 'root' ? null : () => goTo(props, { kind: 'root' })

  function body(p: PaletteProps): ReactNode {
    switch (p.step.kind) {
      case 'root':
        return rootBody(p)
      case 'field':
        return isTyped(p.step.field)
          ? typedFieldBody(p, p.step.field)
          : optionsFieldBody(p, p.step.field)
      case 'mark':
        return markBody(p)
      case 'lock':
        return <LockBody {...p} />
      case 'rename':
        return <RenameBody {...p} />
      case 'reorder':
        return reorderBody(p)
      case 'target':
        return targetBody(p, p.step)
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
      {props.busy ? <BusyFlash /> : null}
      {body(props)}
    </div>
  )
}
