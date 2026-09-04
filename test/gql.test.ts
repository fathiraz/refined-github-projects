import { afterEach, expect, test } from 'bun:test'
import { gql } from '@/lib/gql'
import { patStorage } from '@/lib/storage'

const realFetch = globalThis.fetch
afterEach(() => {
  globalThis.fetch = realFetch
})

test('returns ok:false with retryAfter on 403 instead of throwing', async () => {
  await patStorage.setValue('t')
  globalThis.fetch = (async () =>
    new Response('', {
      status: 403,
      headers: { 'retry-after': '42', 'x-ratelimit-remaining': '0' },
    })) as unknown as typeof fetch

  const res = await gql('query Q { viewer { login } }', {})
  expect(res.ok).toBe(false)
  if (!res.ok) {
    expect(res.error._tag).toBe('GithubRateLimitError')
    expect(res.error.retryAfter).toBe(42)
  }
})

test('unwraps data on success', async () => {
  await patStorage.setValue('t')
  globalThis.fetch = (async () =>
    Response.json({ data: { viewer: { login: 'octo' } } })) as unknown as typeof fetch

  const res = await gql<{ viewer: { login: string } }>('query Q { viewer { login } }', {})
  expect(res).toEqual({ ok: true, data: { viewer: { login: 'octo' } } })
})
