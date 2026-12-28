export const REQUIRED_SCOPES = [
  { scope: 'project', why: 'writes' },
  { scope: 'read:org', why: 'org projects' },
  { scope: 'repo', why: 'issues' },
] as const

export type ScopeStatus = 'unknown' | 'granted' | 'missing'

/**
 * `undefined` — nothing validated yet. `null` — a fine-grained PAT, for which
 * GitHub omits `x-oauth-scopes` entirely. Both draw a neutral dot, never a tick.
 */
export function scopeStatus(granted: readonly string[] | null | undefined, scope: string): ScopeStatus {
  if (granted === undefined || granted === null) return 'unknown'
  return granted.includes(scope) ? 'granted' : 'missing'
}

export const PAT_URL =
  'https://github.com/settings/tokens/new?scopes=project,read:org,repo&description=Refined+GitHub+Projects'

/** Only ever names a scope GitHub told us about. A fine-grained PAT omits
 *  `x-oauth-scopes` entirely, so "nothing missing" is the honest answer. */
export function missingScopes(granted: readonly string[] | null | undefined): string[] {
  return REQUIRED_SCOPES.filter(({ scope }) => scopeStatus(granted, scope) === 'missing').map(
    ({ scope }) => scope,
  )
}
