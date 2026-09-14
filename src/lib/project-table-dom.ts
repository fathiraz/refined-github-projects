/**
 * The DOM has no ProjectV2Item id — only the issue number in the row's link.
 * `fetchProjectFields` resolves this to the real id via its `itemIds` map.
 */
export function itemIdOf(row: HTMLElement): string | null {
  const href = row.querySelector<HTMLAnchorElement>('a[href*="/issues/"]')?.getAttribute('href')
  return href?.match(/\/issues\/(\d+)/)?.[1] ?? null
}

export interface IssueRef {
  owner: string
  name: string
  number: number
}

/** The whole `/owner/repo/issues/121` href, where `itemIdOf` takes only the
 *  number. `ISSUE_PROJECT_ITEM` needs all three parts, and the row's own link
 *  is the only place on the page that carries the repo. */
export function issueRefOf(row: HTMLElement): IssueRef | null {
  const href = row.querySelector<HTMLAnchorElement>('a[href*="/issues/"]')?.getAttribute('href')
  const m = href?.match(/\/([^/]+)\/([^/]+)\/issues\/(\d+)/)
  return m ? { owner: m[1], name: m[2], number: Number(m[3]) } : null
}

export function projectRows(): HTMLElement[] {
  return Array.from(document.querySelectorAll<HTMLElement>('[role="row"]')).filter(
    (r) => r.querySelector('[role="gridcell"]') !== null,
  )
}

export function contextFromUrl(
  url: string,
): { login: string; number: number; isOrg: boolean } | null {
  const m = url.match(/github\.com\/(users|orgs)\/([^/]+)\/projects\/(\d+)/)
  if (!m) return null
  return { login: m[2], number: Number(m[3]), isOrg: m[1] === 'orgs' }
}

/**
 * GitHub sizes the leading gutter from an inline custom property on the table
 * root, and the header's first cell reads the same one — so widening it keeps
 * header and body aligned without inserting a column. Verified live: 60 → 88
 * moves both, no column drifts. GitHub's React rewrites the inline style on
 * re-render, so this is re-applied from the same pass that mounts the rows.
 *
 * 98 is the width that leaves the 18px gap `opt_4a.html:36-40` puts between the
 * row number and the checkbox: GitHub's own handle and number end near 57px,
 * then 18px clear, then a 14px box, then the design's 9px trailing slack.
 */
const GUTTER_VAR = '--column-row-drag-handle-width'
const GUTTER_PX = '98'

export function tableRoot(): HTMLElement | null {
  return document.querySelector<HTMLElement>(`[style*="${GUTTER_VAR}"]`)
}

export function widenGutter(): void {
  const root = tableRoot()
  if (root && root.style.getPropertyValue(GUTTER_VAR) !== GUTTER_PX) {
    root.style.setProperty(GUTTER_VAR, GUTTER_PX)
  }
}

/** The leading gutter cell — the fixed-width column GitHub reserves for the drag
 *  handle and row number, sized from `--column-row-drag-handle-width`. We anchor
 *  the checkbox to this cell rather than to the row number inside it: the cell's
 *  width is fixed, the number's is not, so only the cell holds every checkbox in
 *  one column as rows run from 1 to 143. */
export function rowGutterCell(row: HTMLElement): HTMLElement | null {
  return row.querySelector<HTMLElement>(':scope > [role="gridcell"]:first-child')
}

/** A group header is a row that carries a cell but no column header, holds no
 *  item, and isn't the inline "add item" combobox row. Ported from the
 *  predicate `main` ran against live GitHub markup for a year. */
export function isGroupHeaderRow(el: Element): boolean {
  return (
    el.matches('[role="row"]') &&
    itemIdOf(el as HTMLElement) === null &&
    el.querySelector('[role="cell"], [role="rowheader"]') !== null &&
    el.querySelector('[role="columnheader"]') === null &&
    el.querySelector('input[role="combobox"]') === null
  )
}

export function groupHeaderRows(): HTMLElement[] {
  return Array.from(document.querySelectorAll<HTMLElement>('[role="row"]')).filter(isGroupHeaderRow)
}

export function groupLabel(header: HTMLElement): string | null {
  const cell = header.querySelector<HTMLElement>('[role="cell"], [role="rowheader"]')
  if (!cell) return null
  // The cell also holds the collapse button, item count, and (for iteration
  // groups) an estimate badge and date range — GitHub wraps the group's own
  // name in this span so it can sanitize user content, and it's the only
  // reliable way to read just the name back out.
  const name = cell.querySelector<HTMLElement>('[class*="sanitized-group-header-text"]')
  return (name ?? cell).textContent?.trim() || null
}

/** The group header immediately above `row`, or null in an ungrouped view.
 *  `groupItemIds` walks the same relationship from the header down; this walks
 *  it up, which is what a row picked out of the table needs. */
export function groupLabelAbove(row: HTMLElement): string | null {
  const above = groupHeaderRows().filter(
    (h) => (h.compareDocumentPosition(row) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0,
  )
  return above.length > 0 ? groupLabel(above[above.length - 1]) : null
}

/** Rows are virtualised, so this only ever reports what is currently loaded —
 *  which is exactly what the group checkbox is allowed to claim. */
export function groupItemIds(header: HTMLElement): string[] {
  const headers = groupHeaderRows()
  const next = headers[headers.indexOf(header) + 1] ?? null
  return projectRows()
    .filter((row) => {
      const after = header.compareDocumentPosition(row) & Node.DOCUMENT_POSITION_FOLLOWING
      if (!after) return false
      return next === null || !!(next.compareDocumentPosition(row) & Node.DOCUMENT_POSITION_PRECEDING)
    })
    .map(itemIdOf)
    .filter((id): id is string => id !== null)
}

export function headerRow(): HTMLElement | null {
  return document.querySelector<HTMLElement>('[role="row"]:has([role="columnheader"])')
}

/** The header's own gutter cell: an empty `role="cell"` carrying the same width
 *  variable. It is NOT a `columnheader` — the first of those is the Title cell,
 *  which is where the checkbox used to land. */
export function headerGutterCell(): HTMLElement | null {
  return headerRow()?.querySelector<HTMLElement>(':scope > [role="cell"]:first-child') ?? null
}

/** Item titles for the queue's status line and its failure list. Keyed by the
 *  same issue number `itemIdOf` returns, read off the same anchor. */
export function rowTitles(): Map<string, string> {
  const out = new Map<string, string>()
  for (const row of projectRows()) {
    const id = itemIdOf(row)
    const title = row.querySelector<HTMLAnchorElement>('a[href*="/issues/"]')?.textContent?.trim()
    if (id && title) out.set(id, title)
  }
  return out
}

/** GitHub renders the item's state as an octicon inside the title cell. Pin and
 *  lock state are nowhere in the row markup, so the Mark step pairs those verbs
 *  instead of counting them. A selected id with no row on screen — virtualised
 *  away — is unknown, not open. */
const CLOSED_ICONS =
  '.octicon-issue-closed, .octicon-issue-closed-completed, .octicon-skip, .octicon-git-merge'
const OPEN_ICONS = '.octicon-issue-opened, .octicon-git-pull-request, .octicon-issue-draft'

export function issueStates(ids: ReadonlySet<string>): {
  open: number
  closed: number
  unknown: number
} {
  let open = 0
  let closed = 0
  const counted = new Set<string>()

  for (const row of projectRows()) {
    const id = itemIdOf(row)
    if (id === null || !ids.has(id) || counted.has(id)) continue
    if (row.querySelector(CLOSED_ICONS)) closed++
    else if (row.querySelector(OPEN_ICONS)) open++
    else continue
    counted.add(id)
  }

  return { open, closed, unknown: ids.size - open - closed }
}
