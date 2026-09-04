import { describe, expect, it } from 'vitest'
import { REQUIRED_SCOPES, scopeStatus } from '@/lib/scopes'

describe('scopes', () => {
  it('lists the three required scopes with a one-word why', () => {
    expect(REQUIRED_SCOPES).toEqual([
      { scope: 'project', why: 'writes' },
      { scope: 'read:org', why: 'org boards' },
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
