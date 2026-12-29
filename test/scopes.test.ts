import { describe, expect, it, test } from 'vitest'
import { missingScopes, REQUIRED_SCOPES, scopeStatus } from '@/lib/scopes'

describe('scopes', () => {
  it('lists the three required scopes with a one-word why', () => {
    expect(REQUIRED_SCOPES).toEqual([
      { scope: 'project', why: 'writes' },
      { scope: 'read:org', why: 'org projects' },
      { scope: 'repo', why: 'issues' },
    ])
  })

  it('is unknown before validation has returned', () => {
    expect(scopeStatus(undefined, 'repo')).toBe('unknown')
  })

  it('is unknown for fine-grained tokens, which omit x-oauth-scopes', () => {
    expect(scopeStatus(null, 'repo')).toBe('unknown')
  })

  it('ticks granted scopes and flags missing ones', () => {
    expect(scopeStatus(['repo', 'project'], 'repo')).toBe('granted')
    expect(scopeStatus(['repo', 'project'], 'read:org')).toBe('missing')
  })
})

test('names only the required scopes that are genuinely absent', () => {
  expect(missingScopes(['project', 'repo'])).toEqual(['read:org'])
  expect(missingScopes(['project', 'read:org', 'repo'])).toEqual([])
})

test('a fine-grained PAT reports nothing missing, because nothing is known', () => {
  expect(missingScopes(null)).toEqual([])
  expect(missingScopes(undefined)).toEqual([])
})
