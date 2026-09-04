/**
 * The DOM has no ProjectV2Item id — only the issue number in the row's link.
 * `fetchProjectFields` resolves this to the real id via its `itemIds` map.
 */
export function itemIdOf(row: HTMLElement): string | null {
  const href = row.querySelector<HTMLAnchorElement>('a[href*="/issues/"]')?.getAttribute('href')
  return href?.match(/\/issues\/(\d+)/)?.[1] ?? null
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
 */
const GUTTER_VAR = '--column-row-drag-handle-width'
const GUTTER_PX = '88'

export function tableRoot(): HTMLElement | null {
  return document.querySelector<HTMLElement>(`[style*="${GUTTER_VAR}"]`)
}

export function widenGutter(): void {
  const root = tableRoot()
  if (root && root.style.getPropertyValue(GUTTER_VAR) !== GUTTER_PX) {
    root.style.setProperty(GUTTER_VAR, GUTTER_PX)
  }
}

/** The `draggable` div inside the gutter cell — GitHub's own drag affordance,
 *  holding the row number. We append beside the number; we never own the drag. */
export function rowGutter(row: HTMLElement): HTMLElement | null {
  return row.querySelector<HTMLElement>(':scope > [role="gridcell"]:first-child > div[draggable="true"]')
}
