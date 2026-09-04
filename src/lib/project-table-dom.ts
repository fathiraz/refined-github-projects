/** Marks a row whose control we have already mounted. */
export const MARK = 'data-rgp'

/**
 * GitHub gives project rows a hovercard tag like `issue:12345`. Draft items and
 * some virtualised rows have none, so fall back to the issue number in the link.
 */
export function itemIdOf(row: HTMLElement): string | null {
  const tag = row
    .querySelector<HTMLElement>('[data-hovercard-subject-tag]')
    ?.getAttribute('data-hovercard-subject-tag')
  if (tag) return tag

  const href = row.querySelector<HTMLAnchorElement>('a[href*="/issues/"]')?.getAttribute('href')
  const n = href?.match(/\/issues\/(\d+)/)?.[1]
  return n ? `issue-number:${n}` : null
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
