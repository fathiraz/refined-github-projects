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
