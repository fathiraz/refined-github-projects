import { expect, test } from 'vitest'
import { retryDelayMs, shouldRetry } from '@/lib/query-client'
import { GithubError } from '@/lib/errors'

test('retries rate limits up to 3 attempts and nothing else', () => {
  const rl = new GithubError({ _tag: 'GithubRateLimitError', message: 'x', status: 429, retryAfter: 5 })
  expect(shouldRetry(0, rl)).toBe(true)
  expect(shouldRetry(2, rl)).toBe(false)
  expect(shouldRetry(0, new GithubError({ _tag: 'GithubServerError', message: 'x', status: 500 }))).toBe(
    false,
  )
})

test('waits at least the full Retry-After window', () => {
  const rl = new GithubError({ _tag: 'GithubRateLimitError', message: 'x', status: 429, retryAfter: 42 })
  const d = retryDelayMs(0, rl)
  expect(d).toBeGreaterThanOrEqual(42_000 + 800)
  expect(d).toBeLessThanOrEqual(42_000 + 1200)
})
