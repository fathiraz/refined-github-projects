import { ActionList, Banner, Button } from '@primer/react'
import {
  ArrowRightIcon,
  BlockedIcon,
  CalendarIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CommentIcon,
  CopyIcon,
  DownloadIcon,
  type Icon,
  IssueTracksIcon,
  IterationsIcon,
  NumberIcon,
  PeopleIcon,
  PencilIcon,
  PersonIcon,
  PlusIcon,
  SingleSelectIcon,
  SortAscIcon,
  TagIcon,
  TrashIcon,
  TypographyIcon,
} from '@primer/octicons-react'
import { type KeyboardEvent, type ReactNode, type Ref, useEffect, useId } from 'react'
import { type Chip, type Step, PALETTE_ID, filterFields, optionDomId } from '@/lib/command-bar'
import { focusAddItem } from '@/lib/create-issue-dom'
import { NATIVE_FIELDS, SECTIONS, type Section, hintOf, sectionOf } from '@/lib/field-kinds'
import type { ProjectField, ProjectItem } from '@/lib/github'
import { formatCombo } from '@/lib/keyboard'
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
  root: 'What do you want to change?',
  mark: 'Mark as',
  lock: 'Lock conversations',
  rename: 'Rename',
  reorder: 'Move',
  assign: 'Share out between people',
  target: 'Next to an item',
  duplicate: 'Duplicate with links',
  transfer: 'Transfer',
  delete: 'Remove from project',
  export: 'Export CSV',
  sprint: 'Sprint',
}

/** A root step's dialog heading, which follows the step's `only`. */
const rootHeading = (only: 'fields' | 'actions' | undefined) =>
  only === 'actions' ? 'More' : HEADINGS.root

/** The root listbox's name, read off the rows actually drawn: all actions, all fields, or both. */
const rootListName = (rows: readonly PaletteRowSpec[]) => {
  const fields = rows.some((r) => r.kind === 'field')
  const actions = rows.some((r) => r.kind === 'action')
  return fields && !actions ? 'Fields' : actions && !fields ? 'Actions' : 'Fields and actions'
}

interface PaletteAction {
  kind:
    | 'create'
    | Extract<
        Step['kind'],
        'duplicate' | 'rename' | 'reorder' | 'assign' | 'transfer' | 'delete' | 'export' | 'sprint'
      >
  icon: Icon
  label: string
  hint: string
  /** Old names, kept searchable so a user who knew them still finds the action. */
  aliases: readonly string[]
  /** Chord letter, rendered in the row's own `<kbd>` (Task 6 Step 6). */
  kbd?: string
  /** Selection-count gate. `min` defaults to **1** — a verb needs something to
   *  act on — and `max` is unbounded unless set, so only the two rows with a
   *  real ceiling say anything. */
  min?: number
  max?: number
}

/** Rename, Reorder, Duplicate with links, Transfer, Remove from project and New issue already have their own
 *  drill-down step — this is the Actions group at root that opens them. The
 *  bar's More button opens root narrowed to this group, not a menu of its own. */
export const ACTIONS: PaletteAction[] = [
  {
    kind: 'create',
    icon: PlusIcon,
    label: 'New issue',
    hint: 'Create an issue with project fields set',
    aliases: [],
    min: 0,
  },
  {
    kind: 'sprint',
    icon: IterationsIcon,
    label: 'Sprint',
    hint: 'See how the sprint is going, or end it',
    aliases: [],
    min: 0,
  },
  {
    kind: 'duplicate',
    icon: CopyIcon,
    label: 'Duplicate with links',
    hint: 'Copy one item with its fields and links',
    aliases: ['Deep duplicate'],
    kbd: 'D',
    // Mockup 2i: "available only at a selection of one".
    max: 1,
  },
  {
    kind: 'rename',
    icon: PencilIcon,
    label: 'Rename titles',
    hint: 'Change many titles at once',
    aliases: [],
    kbd: 'R',
  },
  {
    kind: 'reorder',
    icon: SortAscIcon,
    label: 'Move items',
    hint: 'Move to the top, bottom or next to an item',
    aliases: [
      'Reorder items',
      'Reorder',
      'Custom position',
      'Top of board',
      'Bottom of board',
      'Move to top',
      'Move to bottom',
    ],
    kbd: 'O',
  },
  {
    kind: 'assign',
    icon: PeopleIcon,
    label: 'Share out between people',
    hint: 'Share the items between people you pick',
    aliases: ['Random assign'],
    kbd: 'A',
  },
  {
    kind: 'transfer',
    icon: ArrowRightIcon,
    label: 'Transfer issues',
    hint: 'Move issues to another repository',
    aliases: [],
    kbd: 'T',
  },
  {
    kind: 'export',
    icon: DownloadIcon,
    label: 'Export CSV',
    hint: 'Download the selected items as a spreadsheet',
    aliases: [],
    kbd: '⌘⇧V',
  },
  {
    kind: 'delete',
    icon: TrashIcon,
    label: 'Remove from project',
    hint: 'The issues stay on GitHub',
    aliases: ['Delete'],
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
  /** Whether bare single-letter shortcuts are enabled; hides single-letter hints when off. */
  showSingleKey?: boolean
}

/** Mockup 2i's own ceiling frame, verbatim — the one line every refused
 *  `fire()`/`apply()` shows, defined once so it can't drift between steps. */
export const BUSY_MESSAGE = 'Another change is still running. Try again when it finishes.'

export function BusyNote() {
  return (
    <p className="rgp-step-note rgp-busy" role="status">
      {BUSY_MESSAGE}
    </p>
  )
}

/** The one Banner of a step or dialog: a landmark named by its title, so a surface shows at most
 *  one (a blocking error, else a warning to act on); every other message is a plain
 *  `.rgp-step-note`. An error that shows up after the surface opened is wrapped in an alert so
 *  it is announced when it appears. */
export function StepBanner(props: {
  variant: 'critical' | 'warning'
  title: string
  description?: string
  alert?: boolean
}): ReactNode {
  const banner = (
    <Banner
      variant={props.variant}
      layout="compact"
      title={props.title}
      description={props.description}
    />
  )
  return props.alert ? <div role="alert">{banner}</div> : banner
}

/** `dataType` maps to the closest existing octicon — the mockup's `◐ ↻ ⏱`
 *  glyphs are placeholders for exactly these. */
export function FieldIcon({ dataType }: { dataType: string }) {
  switch (dataType) {
    case 'SINGLE_SELECT':
      return <SingleSelectIcon size={14} />
    case 'ITERATION':
      return <IterationsIcon size={14} />
    case 'NUMBER':
      return <NumberIcon size={14} />
    case 'DATE':
      return <CalendarIcon size={14} />
    case 'RGP_ASSIGNEES':
      return <PersonIcon size={14} />
    case 'RGP_LABELS':
      return <TagIcon size={14} />
    case 'RGP_COMMENT':
      return <CommentIcon size={14} />
    case 'RGP_PARENT':
    case 'RGP_BLOCKING':
      return <IssueTracksIcon size={14} />
    case 'RGP_BLOCKED_BY':
      return <BlockedIcon size={14} />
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
 *  bar's id. A listbox holds only options and `Group`s. Primer's ActionList draws it; its focus
 *  zone is off because focus stays in the input that drives the list. */
/** Prevents a stationary pointer over a scrolled list from stealing the keyboard highlight. */
let hoverLocked = false
let lastPointer: { x: number; y: number } | null = null

export function listKeyDown(
  e: KeyboardEvent<HTMLElement>,
  at: number,
  count: number,
  onPick: (index: number) => void,
  onMove: (index: number) => void,
  canPick: (index: number) => boolean = () => true,
): void {
  if (e.nativeEvent.isComposing) return
  if (e.key === 'Enter') {
    e.preventDefault()
    if (at >= 0 && at < count && canPick(at)) onPick(at)
  } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault()
    const step = e.key === 'ArrowDown' ? 1 : -1
    for (let i = at + step; i >= 0 && i < count; i += step) {
      if (canPick(i)) {
        onMove(i)
        break
      }
    }
  }
}

export function OptionList({
  label,
  bare,
  id,
  children,
}: {
  label: string
  bare?: boolean
  /** For a bare list whose own search box points at it with `aria-controls`. */
  id?: string
  children: ReactNode
}) {
  useEffect(
    () => () => {
      hoverLocked = false
    },
    [],
  )
  return (
    <ActionList
      id={id ?? (bare ? undefined : PALETTE_ID)}
      className="rgp-palette-list"
      role="listbox"
      aria-label={label}
      disableFocusZone
      onScroll={() => {
        hoverLocked = true
      }}
      onMouseMove={(e) => {
        if (lastPointer === null || e.clientX !== lastPointer.x || e.clientY !== lastPointer.y) {
          lastPointer = { x: e.clientX, y: e.clientY }
          hoverLocked = false
        }
      }}
    >
      {children}
    </ActionList>
  )
}

/** A heading and its options, named to a screen reader as one group. Not `ActionList.Group`:
 *  inside a listbox that names the group by `aria-label` and hides the heading. */
export function Group({ label, children }: { label: string; children: ReactNode }) {
  const id = useId()
  return (
    <li role="group" aria-labelledby={id}>
      <div id={id} className="rgp-palette-group">
        {label}
      </div>
      <ul role="presentation">{children}</ul>
    </li>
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
 *  the arrow keys and the mouse index the same array. `only` keeps one part of
 *  the list while nothing is typed; a query searches fields and actions alike. */
export function paletteRows(
  fields: readonly ProjectField[],
  query: string,
  chips: readonly Chip[],
  count: number,
  recent: readonly string[] = [],
  only?: 'fields' | 'actions',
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
      [a.label, a.hint, ...a.aliases].some((s) => s.toLowerCase().includes(q)),
  ).map((action) => ({ kind: 'action' as const, section: 'Actions' as const, action }))
  // Fields need a selection to write to; at zero only the actions list.
  const part = query.trim() ? undefined : only
  if (part === 'actions') return actions
  if (part === 'fields') return count === 0 ? [] : bySection
  return count === 0 ? actions : [...bySection, ...actions]
}

interface RowProps {
  id: string
  /** The bar's highlight. A list a search box of its own drives has none, so all three are
   *  optional; without them no row is selected and hovering moves nothing. */
  index?: number
  active?: number
  setActive?: (i: number) => void
  icon?: ReactNode
  /** Text, or a label's own coloured pill in the label picker. */
  label: ReactNode
  hint?: string
  /** Chord letter, drawn as `.rgp-kbd` — mockup 2e/2f/2g put it on action and mark rows. */
  kbd?: string
  /** Right-hand chevron on rows that drill down. */
  chevron?: boolean
  /** Reorder's three rows disable while the project query hasn't resolved. */
  disabled?: boolean
  /** A list driven from a search box keeps its rows out of the Tab order. */
  tabIndex?: number
  onSelect: () => void
}

/** One option on Primer's ActionList. The bar input keeps focus and names this row with
 *  `aria-activedescendant`, so the row carries the id, `aria-selected` and the mouse handlers;
 *  a press must not take focus from the input. A disabled row leaves the Tab order, as a
 *  disabled button did. */
export function PaletteRow(p: RowProps) {
  const on = p.active !== undefined && p.index === p.active
  return (
    <ActionList.Item
      role="option"
      id={optionDomId(p.id)}
      aria-selected={on}
      active={on}
      disabled={p.disabled}
      tabIndex={p.disabled ? -1 : (p.tabIndex ?? 0)}
      onMouseDown={(e) => e.preventDefault()}
      onMouseEnter={() => {
        if (!hoverLocked && !p.disabled && p.index !== undefined) p.setActive?.(p.index)
      }}
      onMouseMove={(e) => {
        if (!hoverLocked) return
        if (lastPointer === null || e.clientX !== lastPointer.x || e.clientY !== lastPointer.y) {
          lastPointer = { x: e.clientX, y: e.clientY }
          hoverLocked = false
          if (!p.disabled && p.index !== undefined) p.setActive?.(p.index)
        }
      }}
      onSelect={p.onSelect}
    >
      {p.icon ? <ActionList.LeadingVisual>{p.icon}</ActionList.LeadingVisual> : null}
      {p.label}
      {p.hint ? <ActionList.Description variant="block">{p.hint}</ActionList.Description> : null}
      {p.kbd || p.chevron ? (
        <ActionList.TrailingVisual>
          {p.kbd ? <kbd className="rgp-kbd">{formatCombo(p.kbd)}</kbd> : null}
          {p.chevron ? <ChevronRightIcon size={12} /> : null}
        </ActionList.TrailingVisual>
      ) : null}
    </ActionList.Item>
  )
}

/** Root: the four mockup 2d sections in order, each `filterFields`-filtered,
 *  then the Actions group gated by the selection count. One flat index range
 *  across every group is what lets the bar's arrow-key `active` track the row
 *  actually under the pointer. */
function rootBody(props: PaletteProps, only: 'fields' | 'actions' | undefined): ReactNode {
  const { fields, query, chips, active, setActive, selected, recent } = props
  const rows = paletteRows(fields, query, chips, selected.size, recent, only)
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
      {recent.length === 0 && !query.trim() && only !== 'actions' ? (
        <div className="rgp-palette-note">
          Fields you edit appear under Recent for quick access.
        </div>
      ) : null}
      {query.trim() && selected.size > 0 && !rows.some((r) => r.kind === 'field') ? (
        <div className="rgp-palette-note">No fields match &quot;{query.trim()}&quot;.</div>
      ) : null}
      <OptionList label={rootListName(rows)}>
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
                kbd={
                  row.kind === 'action' &&
                  row.action.kbd &&
                  (props.showSingleKey !== false || row.action.kbd.includes('⌘'))
                    ? row.action.kbd
                    : undefined
                }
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
  const heading =
    step.kind === 'field'
      ? step.field.name
      : step.kind === 'root'
        ? rootHeading(step.only)
        : HEADINGS[step.kind]
  const back = step.kind === 'root' ? null : () => props.goTo({ kind: 'root' })

  function body(p: PaletteProps): ReactNode {
    switch (p.step.kind) {
      case 'root':
        return rootBody(p, p.step.only)
      case 'field':
        return (
          <FieldEditor
            field={p.step.field}
            items={selectedItems(p)}
            pending={selectedItems(p).length < p.selected.size}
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
      {props.busy ? <BusyNote /> : null}
      {body(props)}
    </div>
  )
}
