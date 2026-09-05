import { describe, expect, it, test } from 'vitest'
import { popupView, statusCallout } from '@/lib/popup-state'

const base = { ready: true, info: null, editing: false, busy: false, error: null, confirming: false }

describe('popupView', () => {
  it('is loading until the token status resolves', () => {
    const v = popupView({ ...base, ready: false })
    expect(v.kind).toBe('loading')
    expect(v.showField).toBe(false)
    expect(v.showDemoCard).toBe(false)
  })

  it('is cold with no token', () => {
    const v = popupView(base)
    expect(v.kind).toBe('cold')
    expect(v.showField).toBe(true)
    expect(v.primaryLabel).toBe('Validate and save')
    expect(v.primaryDisabled).toBe(true) // empty token
  })

  it('enables the primary once a token is typed', () => {
    expect(popupView({ ...base, token: 'ghp_x' }).primaryDisabled).toBe(false)
  })

  it('is in-flight while validating, with the field locked', () => {
    const v = popupView({ ...base, token: 'ghp_x', busy: true })
    expect(v.kind).toBe('inflight')
    expect(v.fieldDisabled).toBe(true)
    expect(v.primaryLabel).toBe('Validating…')
    expect(v.primaryDisabled).toBe(true)
  })

  it('is rejected when validation returns an error, keeping the demo card', () => {
    const v = popupView({ ...base, token: 'ghp_x', error: 'Bad credentials' })
    expect(v.kind).toBe('rejected')
    expect(v.showField).toBe(true)
    expect(v.fieldInvalid).toBe(true)
    expect(v.showDemoCard).toBe(true)
  })

  it('is connected once a token resolves, and hides the field', () => {
    const v = popupView({ ...base, info: { login: 'fathiraz', scopes: ['repo'], checkedAt: 0 } })
    expect(v.kind).toBe('connected')
    expect(v.showField).toBe(false)
    expect(v.showDemoCard).toBe(false)
    expect(v.showReplayTour).toBe(true)
  })

  it('returns to a blank field while changing a connected token', () => {
    const v = popupView({ ...base, info: { login: 'fathiraz', scopes: [], checkedAt: 0 }, editing: true })
    expect(v.kind).toBe('cold')
    expect(v.showField).toBe(true)
  })
})

const connectedBase = {
  ready: true,
  info: { login: 'f', scopes: null, checkedAt: 0 },
  editing: false,
  busy: false,
  error: null,
  confirming: false,
  token: '',
}

test('confirming a disconnect is its own state', () => {
  expect(popupView({ ...connectedBase, confirming: true }).kind).toBe('confirm')
  expect(popupView({ ...connectedBase, confirming: true }).showField).toBe(false)
})

test('the demo card never appears over a connected or confirming popup', () => {
  expect(popupView(connectedBase).showDemoCard).toBe(false)
  expect(popupView({ ...connectedBase, confirming: true }).showDemoCard).toBe(false)
})

test('an in-flight validation outranks a stale confirm', () => {
  expect(popupView({ ...connectedBase, confirming: true, busy: true }).kind).toBe('inflight')
})

test('confirming without a token is impossible', () => {
  expect(popupView({ ...connectedBase, info: null, confirming: true }).kind).toBe('cold')
})

describe('statusCallout', () => {
  it('says nothing while the token is still loading', () => {
    expect(statusCallout('loading')).toBeNull()
  })

  it('names the account when connected', () => {
    expect(statusCallout('connected', { login: 'fathiraz' })).toEqual({
      tone: 'success',
      text: 'Connected as @fathiraz',
    })
  })

  it("surfaces GitHub's own words on rejection", () => {
    expect(statusCallout('rejected', { error: 'Bad credentials' })).toEqual({
      tone: 'danger',
      text: 'Bad credentials',
    })
  })

  it('falls back to a plain message when there is no error text', () => {
    expect(statusCallout('rejected')?.text).toBe('GitHub rejected this token.')
  })

  it('warns rather than alarms mid disconnect-confirm — nothing is revoked yet', () => {
    expect(statusCallout('confirm')?.tone).toBe('attention')
  })

  it('covers every state the shell can be in', () => {
    const kinds = ['loading', 'cold', 'inflight', 'connected', 'confirm', 'rejected'] as const
    for (const kind of kinds) expect(() => statusCallout(kind)).not.toThrow()
  })
})
