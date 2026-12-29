import { CheckIcon, DashIcon } from '@primer/octicons-react'
import {
  groupHeaderRows,
  groupItemIds,
  groupLabel,
  headerGutterCell,
  itemIdOf,
  projectKey,
  projectRows,
  rowGutterCell,
  widenGutter,
} from '@/lib/project-table-dom'
import { selection, triState, useSelection } from '@/lib/selection-store'
import { sweepSlots, syncSlot } from '@/lib/slots'

/** `ids` is a getter, read on every render and again on click: the DOM it reads
 *  from keeps changing (rows load, GitHub reuses row elements), so a list captured
 *  at mount would act on rows that are no longer there. */
export function TriCheckbox({
  ids,
  label,
  itemKey,
}: {
  ids: () => string[]
  /** A getter like `ids`: a row's title can change under a box that stays mounted. */
  label: string | (() => string)
  /** The row's `owner/repo#number`, so tools never depend on the box's name. */
  itemKey?: string
}) {
  const state = triState(ids(), useSelection())
  const toggle = () => selection.toggleMany(ids())
  return (
    <span
      className="rgp-cb"
      role="checkbox"
      tabIndex={0}
      aria-checked={state === 'all' ? 'true' : state === 'some' ? 'mixed' : 'false'}
      aria-label={`Select ${typeof label === 'function' ? label() : label}`}
      data-rgp-key={itemKey}
      onMouseDown={(e) => {
        // ...nor start a drag of the row, which GitHub begins on mousedown.
        e.stopPropagation()
        e.preventDefault()
        e.currentTarget.focus() // preventDefault also stops the press from focusing the box
      }}
      onClick={(e) => {
        // Mounted inside GitHub's own clickable/expandable cell — don't let a
        // toggle also open the title's editor or collapse the group.
        e.stopPropagation()
        toggle()
      }}
      onKeyDown={(e) => {
        if (e.key === ' ' || e.key === 'Enter') {
          e.preventDefault()
          e.stopPropagation()
          toggle()
        }
      }}
    >
      {state === 'all' ? <CheckIcon size={12} /> : state === 'some' ? <DashIcon size={12} /> : null}
    </span>
  )
}

export function loadedIds(): string[] {
  return projectRows()
    .map(itemIdOf)
    .filter((id): id is string => id !== null)
}

// A row's own id, read when its box renders and again when it is clicked. GitHub
// reuses row elements as the list scrolls, so an id captured at mount could name
// the issue the row showed before.
const rowIds = (row: HTMLElement) => () => {
  const id = itemIdOf(row)
  return id ? [id] : []
}

// The title a person sees and hears; the key stands in while the link has no text.
const rowTitle = (row: HTMLElement, key: string) =>
  row.querySelector('a[href*="/issues/"]')?.textContent?.trim() || key

export function mountRows(): void {
  const project = projectKey(location.href)
  selection.scope(project)
  // GitHub navigates without a reload: off a project, its rows are not ours to box.
  if (project === null) {
    sweepSlots(true)
    return
  }
  widenGutter()
  sweepSlots()

  for (const row of projectRows()) {
    const cell = rowGutterCell(row)
    if (!cell) continue
    const key = itemIdOf(row)
    cell.classList.toggle('rgp-gutter', key !== null)
    // Re-render a row's box only when its title text changed since the last pass:
    // a render per pass across hundreds of rows is the cost this avoids.
    const title = key === null ? null : rowTitle(row, key)
    const existing = cell.querySelector<HTMLElement>(':scope > .rgp-slot')
    const refresh = existing !== null && existing.dataset.rgpTitle !== title
    syncSlot(
      cell,
      key,
      () => (
        <TriCheckbox
          ids={rowIds(row)}
          label={() => rowTitle(row, key ?? 'item')}
          itemKey={key ?? undefined}
        />
      ),
      (slot) => {
        slot.classList.add('rgp-slot-gutter')
        cell.append(slot)
      },
      refresh,
    )
    const slot = cell.querySelector<HTMLElement>(':scope > .rgp-slot')
    if (slot && title !== null) slot.dataset.rgpTitle = title
  }

  // Group and header boxes read the live DOM, so they repaint on every pass:
  // more rows may have loaded since they last drew.
  // Keyed by position, not label: a label read off the whole cell can carry the item count,
  // and a key that changes with it would rebuild the box on every count change.
  for (const [i, header] of groupHeaderRows().entries()) {
    const host = header.querySelector<HTMLElement>('[role="cell"], [role="rowheader"]')
    if (!host) continue
    const label = groupLabel(header) ?? 'group'
    syncSlot(
      host,
      `group-${i}`,
      () => <TriCheckbox ids={() => groupItemIds(header)} label={label} />,
      (slot) => {
        slot.classList.add('rgp-slot-group')
        const expand = host.querySelector('button')
        if (expand) expand.after(slot)
        else host.prepend(slot)
      },
      true,
    )
  }

  const headCell = headerGutterCell()
  if (headCell) {
    headCell.classList.add('rgp-gutter')
    syncSlot(
      headCell,
      'all',
      () => <TriCheckbox ids={loadedIds} label="all loaded items" />,
      (slot) => {
        slot.classList.add('rgp-slot-gutter')
        headCell.append(slot)
      },
      true,
    )
  }
}
