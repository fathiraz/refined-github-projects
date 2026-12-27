import { Button, Flash } from '@primer/react'
import {
  ArrowRightIcon,
  CalendarIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CopyIcon,
  DownloadIcon,
  type Icon,
  IterationsIcon,
  NumberIcon,
  PeopleIcon,
  PencilIcon,
  PlusIcon,
  SingleSelectIcon,
  SortAscIcon,
  TrashIcon,
  TypographyIcon,
} from '@primer/octicons-react'
import type { ReactNode, Ref } from 'react'
import {
  type Chip,
  type Step,
  PALETTE_ID,
  filterFields,
  optionDomId,
} from '@/lib/command-bar'
import { focusAddItem } from '@/lib/create-issue-dom'
import { NATIVE_FIELDS, SECTIONS, type Section, hintOf, sectionOf } from '@/lib/field-kinds'
import type { ProjectField, ProjectItem } from '@/lib/github'
import { backFrom } from '@/lib/palette-store'
import { itemKey } from '@/lib/project-table-dom'
import { type QueueRun, type WriteTask, enqueueWrites } from '@/lib/write-queue'
import { AssignBody } from '@/ui/assign-step'
import { DeleteBody } from '@/ui/delete-step'
import { ExportBody } from '@/ui/export-step'
import { FieldEditor } from '@/ui/field-editor'
import { LockBody, markBody } from '@/ui/mark-step'
import { reorderBody, targetBody } from '@/ui/reorder-step'
import { RenameBody } from '@/ui/rename-step'
import { SprintBody } from '@/ui/sprint-step'
import { TransferBody } from '@/ui/transfer-step'

/** `field` is excluded on purpose — that step is headed by the field's own
 *  name, so an entry here would never be read. */
const HEADINGS: Record<Exclude<Step['kind'], 'field'>, string> = {
  root: 'Set a field',
  mark: 'Mark',
  lock: 'Lock conversations',
  rename: 'Rename',
  reorder: 'Reorder',
  assign: 'Random assign',
  target: 'Custom position',
  duplicate: 'Deep duplicate',
  transfer: 'Transfer',
  delete: 'Delete',
  export: 'Export CSV',
  sprint: 'Sprint',
}

export interface PaletteAction {
  kind:
    | 'create'
    | Extract<
        Step['kind'],
        'duplicate' | 'rename' | 'reorder' | 'assign' | 'transfer' | 'delete' | 'export' | 'sprint'
      >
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

/** Rename, Reorder, Deep duplicate, Transfer, Delete and New issue already have their own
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
    kind: 'sprint',
    icon: IterationsIcon,
    label: 'Sprint',
    hint: 'Progress, settings and End Sprint',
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
  {
    kind: 'assign',
    icon: PeopleIcon,
    label: 'Random assign',
    hint: 'Spread the items across people you pick',
    kbd: 'A',
  },
  {
    kind: 'transfer',
    icon: ArrowRightIcon,
    label: 'Transfer issues',
    hint: 'Move issues to another repository',
    kbd: 'T',
  },
  {
    kind: 'export',
    icon: DownloadIcon,
    label: 'Export CSV',
    hint: 'Download the selected items as a spreadsheet',
    kbd: '⌘⇧V',
  },
  {
    kind: 'delete',
    icon: TrashIcon,
    label: 'Delete',
    hint: 'Remove from the project; the issues stay',
    kbd: '⌘⇧⌫',
  },
]

export interface PaletteProps {
  step: Step
  setStep: (step: Step) => void
  query: string
  setQuery: (query: string) => void
  fields: ProjectField[]
  /** The project has more fields than were read; Export refuses on it. */
  fieldsTruncated: boolean
  items: ProjectItem[]
  projectId: string | undefined
  selected: ReadonlySet<string>
  /** Chips already staged — `filterFields` reads this as its third argument so
   *  a field already set drops out of the root list. */
  chips: Chip[]
  /** Field ids of the last three applied, newest first — owned by the bar so
   *  it survives `apply()` clearing the chips. */
  recent: readonly string[]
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
  /** Moves to another step, or closes the palette with `null`. Resets the
   *  query, highlighted row and busy flag, and hands focus
   *  back to the bar's input. Owned by selection-bar.tsx, which also drives
   *  transitions the palette cannot (chords, Escape, Enter, Apply). */
  goTo: (next: Step | null) => void
  /** Set once a `fire()`/`apply()` gets refused by `enqueueWrites` because a
   *  differently-named run is already live. One flag, owned by the bar like
   *  `active`, shared by every step instead of each keeping its own. */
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

/** The one listbox every palette list renders through, so the bar input's `aria-controls`
 *  always resolves. `bare` is for a list a search box of its own drives: it must not claim the
 *  bar's id. A listbox holds only options and `Group`s. */
export function OptionList({
  label,
  bare,
  children,
}: {
  label: string
  bare?: boolean
  children: ReactNode
}) {
  return (
    <div
      id={bare ? undefined : PALETTE_ID}
      className="rgp-palette-list"
      role="listbox"
      aria-label={label}
    >
      {children}
    </div>
  )
}

/** A heading and its options, named to a screen reader as one group. */
export function Group({ label, children }: { label: string; children: ReactNode }) {
  const id = `rgp-group-${label.toLowerCase().replace(/\W+/g, '-')}`
  return (
    <div role="group" aria-labelledby={id}>
      <div id={id} className="rgp-palette-group">
        {label}
      </div>
      {children}
    </div>
  )
}

/** The foot every step shares: Cancel first, then the step's own buttons. */
export function StepFoot({
  onCancel,
  cancelRef,
  children,
}: {
  onCancel: () => void
  /** For the steps that put focus on Cancel as the safe choice. */
  cancelRef?: Ref<HTMLButtonElement>
  children?: ReactNode
}) {
  return (
    <div className="rgp-palette-foot">
      <Button ref={cancelRef} size="small" variant="invisible" onClick={onCancel}>
        Cancel
      </Button>
      {children}
    </div>
  )
}

/** Starts a step's writes. A refused run shows the busy note and the palette stays open; a
 *  started one closes it. A step that also drops the selection does that itself. */
export function runStep(p: PaletteProps, tasks: WriteTask[], run?: QueueRun): boolean {
  const started = enqueueWrites(tasks, run)
  if (started) p.close()
  else p.setBusy(true)
  return started
}

/** One rule for a root row, for the click here and for Enter in the bar. */
export function selectRow(
  row: PaletteRowSpec,
  goTo: (next: Step | null) => void,
  close: () => void,
): void {
  if (row.kind === 'field') {
    goTo({ kind: 'field', field: row.field })
  } else if (row.action.kind === 'create') {
    // Mockup 9a: GitHub's dialog is the create flow. This row's whole job is to put the user
    // in front of it.
    focusAddItem()
    close()
  } else {
    goTo({ kind: row.action.kind })
  }
}

/** The flat, ordered root list. `rowsFor` in selection-bar.tsx returns this so
 *  the arrow keys and the mouse index the same array. */
export function paletteRows(
  fields: readonly ProjectField[],
  query: string,
  chips: readonly Chip[],
  count: number,
  recent: readonly string[] = [],
): PaletteRowSpec[] {
  const all = [...NATIVE_FIELDS, ...fields]
  // Recent keeps the order applied, newest first; every other section reads A to Z.
  const bySection = SECTIONS.flatMap((section) =>
    filterFields(
      section === 'Recent'
        ? recent.flatMap((id) => all.filter((f) => f.id === id))
        : all
            .filter((f) => sectionOf(f, recent) === section)
            .sort((a, b) => a.name.localeCompare(b.name)),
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
  /** A list driven from a search box keeps its rows out of the Tab order. */
  tabIndex?: number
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
      tabIndex={p.tabIndex}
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
  const { fields, query, chips, active, setActive, selected, recent } = props
  const rows = paletteRows(fields, query, chips, selected.size, recent)
  // Sections are runs of rows (`paletteRows` keeps each one together); `i` is the flat index.
  const sections: [PaletteRowSpec['section'], { row: PaletteRowSpec; i: number }[]][] = []
  rows.forEach((row, i) => {
    const last = sections[sections.length - 1]
    if (last?.[0] === row.section) last[1].push({ row, i })
    else sections.push([row.section, [{ row, i }]])
  })

  return (
    <>
      {/* Mockup 2d: "the hint explains it rather than hiding it". */}
      {recent.length === 0 && !query.trim() ? (
        <div className="rgp-palette-note">Fields you edit appear under Recent for quick access.</div>
      ) : null}
      {query.trim() && selected.size > 0 && !rows.some((r) => r.kind === 'field') ? (
        <div className="rgp-palette-note">No fields match the query, try a different search.</div>
      ) : null}
      <OptionList label="Project fields">
        {sections.map(([section, group]) => (
          <Group key={section} label={section}>
            {group.map(({ row, i }) => (
              <PaletteRow
                key={row.kind === 'field' ? row.field.id : row.action.kind}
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
                onSelect={() => selectRow(row, props.goTo, props.close)}
              />
            ))}
          </Group>
        ))}
      </OptionList>
    </>
  )
}

/** The items a field step's `FieldEditor` writes to — the repo scope and the
 *  issue search's exclusion list both read from this. */
function selectedItems(props: PaletteProps): ProjectItem[] {
  return props.items.filter((i) => props.selected.has(itemKey(i)))
}

export function Palette(props: PaletteProps) {
  const { step } = props
  const heading = step.kind === 'field' ? step.field.name : HEADINGS[step.kind]
  const back = step.kind === 'root' ? null : () => props.goTo({ kind: 'root' })

  function body(p: PaletteProps): ReactNode {
    switch (p.step.kind) {
      case 'root':
        return rootBody(p)
      case 'field':
        return (
          <FieldEditor
            field={p.step.field}
            items={selectedItems(p)}
            bar={{ query: p.query, active: p.active, setActive: p.setActive }}
            onCommit={(chip) => {
              p.addChip(chip)
              p.goTo({ kind: 'root' })
            }}
            onCancel={() => p.goTo({ kind: 'root' })}
          />
        )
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
      case 'assign':
        return <AssignBody {...p} />
      case 'transfer':
        return <TransferBody {...p} />
      case 'delete':
        return <DeleteBody {...p} />
      case 'export':
        return <ExportBody {...p} />
      case 'sprint':
        return <SprintBody {...p} />
      case 'duplicate':
        // The duplicate dialog renders in selection-bar.tsx, not in the palette.
        return null
      default: {
        const unreachable: never = p.step
        return unreachable
      }
    }
  }

  return (
    <div
      className={`rgp-palette rgp-palette-${step.kind}`}
      role="dialog"
      aria-label={heading}
      // Esc inside a step goes back to the field list, then closes (Sprint's views take it first).
      // Stopped: past the re-render its target is detached, and keyboard.ts would act on it again.
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || e.defaultPrevented || e.nativeEvent.isComposing) return
        e.preventDefault()
        e.stopPropagation()
        props.goTo(backFrom(step))
      }}
    >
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
