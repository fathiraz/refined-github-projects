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
import { selection } from '@/lib/selection-store'
import { sweepSlots, syncSlot } from '@/lib/slots'
import { TriCheckbox } from '@/ui/tri-checkbox'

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

export function mountRows(): void {
  selection.scope(projectKey(location.href))
  widenGutter()
  sweepSlots()

  for (const row of projectRows()) {
    const cell = rowGutterCell(row)
    if (!cell) continue
    const key = itemIdOf(row)
    cell.classList.toggle('rgp-gutter', key !== null)
    syncSlot(
      cell,
      key,
      () => <TriCheckbox ids={rowIds(row)} label="item" />,
      (slot) => {
        slot.classList.add('rgp-slot-gutter')
        cell.append(slot)
      },
    )
  }

  // Group and header boxes read the live DOM, so they repaint on every pass:
  // more rows may have loaded since they last drew.
  for (const header of groupHeaderRows()) {
    const host = header.querySelector<HTMLElement>('[role="cell"], [role="rowheader"]')
    if (!host) continue
    const label = groupLabel(header) ?? 'group'
    syncSlot(
      host,
      label,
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
