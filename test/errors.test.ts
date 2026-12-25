import { describe, it, expect } from 'vitest'

import { GithubError, classifyHttpError } from '@/lib/errors'
import { serialize } from '@/lib/gql'

describe('GithubError', () => {
  it('carries tag, status, retryAfter and a cause-derived message', () => {
    const rl = new GithubError({
      _tag: 'GithubRateLimitError',
      message: 'slow down',
      status: 429,
      retryAfter: 60,
    })
    expect([rl._tag, rl.name, rl.status, rl.retryAfter]).toEqual([
      'GithubRateLimitError',
      'GithubRateLimitError',
      429,
      60,
    ])
    expect(rl).toBeInstanceOf(Error)

    const net = new GithubError({ _tag: 'GithubNetworkError', cause: new Error('offline') })
    expect(net.message).toBe('offline')
    expect(net.retryAfter).toBe(0)
  })

  it('survives the message boundary (serialize → constructor round-trip)', () => {
    const original = new GithubError({
      _tag: 'GithubRateLimitError',
      message: 'x',
      status: 429,
      retryAfter: 7,
    })
    const round = new GithubError(serialize(original))
    expect([round._tag, round.status, round.retryAfter, round.message]).toEqual([
      'GithubRateLimitError',
      429,
      7,
      'x',
    ])
  })
})

describe('classifyHttpError', () => {
  it('401 → GithubAuthError', () => {
    const err = classifyHttpError({ status: 401, message: 'Unauthorized', retryAfter: 0 })
    expect(err._tag).toBe('GithubAuthError')
  })

  it('429 → GithubRateLimitError with retryAfter preserved', () => {
    const err = classifyHttpError({ status: 429, message: 'rate', retryAfter: 60 })
    expect(err._tag).toBe('GithubRateLimitError')
    if (err._tag === 'GithubRateLimitError') expect(err.retryAfter).toBe(60)
  })

  it('403 with x-ratelimit-remaining=0 → GithubRateLimitError (secondary rate limit)', () => {
    const err = classifyHttpError({
      status: 403,
      message: 'forbidden',
      retryAfter: 0,
      rateLimitRemaining: 0,
    })
    expect(err._tag).toBe('GithubRateLimitError')
  })

  it('403 with x-ratelimit-remaining > 0 → GithubClientError (permission failure)', () => {
    const err = classifyHttpError({
      status: 403,
      message: 'permission denied',
      retryAfter: 0,
      rateLimitRemaining: 4998,
    })
    expect(err._tag).toBe('GithubClientError')
    if (err._tag === 'GithubClientError') {
      expect(err.status).toBe(403)
      expect(err.message).toBe('permission denied')
    }
  })

  it('403 with a Retry-After → GithubRateLimitError, whatever the remaining count says', () => {
    for (const rateLimitRemaining of [undefined, null, 4998]) {
      const err = classifyHttpError({
        status: 403,
        message: 'secondary rate limit',
        retryAfter: 60,
        rateLimitRemaining,
      })
      expect(err._tag).toBe('GithubRateLimitError')
      expect(err.retryAfter).toBe(60)
    }
  })

  it('403 with x-ratelimit-remaining missing → GithubClientError (defaults to permission)', () => {
    const err = classifyHttpError({ status: 403, message: 'forbidden', retryAfter: 0 })
    expect(err._tag).toBe('GithubClientError')
  })

  it('500 → GithubServerError', () => {
    const err = classifyHttpError({ status: 500, message: 'down', retryAfter: 0 })
    expect(err._tag).toBe('GithubServerError')
  })

  it('422 → GithubClientError', () => {
    const err = classifyHttpError({ status: 422, message: 'bad', retryAfter: 0 })
    expect(err._tag).toBe('GithubClientError')
  })
})
