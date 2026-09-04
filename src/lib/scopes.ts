export const REQUIRED_SCOPES = [
  { scope: 'project', why: 'writes' },
  { scope: 'read:org', why: 'org boards' },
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
