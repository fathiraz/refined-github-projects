import { afterEach, expect, test } from 'vitest'
import { decode, githubFetch, gql } from '@/lib/gql'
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

test('decode surfaces a GraphQL errors[] payload as serialized data', async () => {
  const res = await decode(Response.json({ errors: [{ message: 'Field does not exist' }] }))
  expect(res.ok).toBe(false)
  if (!res.ok) {
    expect(res.error._tag).toBe('GithubGraphQLError')
    expect(res.error.message).toBe('Field does not exist')
  }
})

test('decode surfaces a malformed body as serialized data, never a throw', async () => {
  const res = await decode(new Response('<html>502</html>'))
  expect(res.ok).toBe(false)
  if (!res.ok) expect(res.error._tag).toBe('GithubDecodeError')
})

test('the beforeRequest hook injects the stored PAT', async () => {
  await patStorage.setValue('stored-pat')
  let seen: string | null = null
  globalThis.fetch = (async (req: Request) => {
    seen = req.headers.get('Authorization')
    return Response.json({ data: {} })
  }) as unknown as typeof fetch

  await gql('query Q { viewer { login } }', {})
  expect(seen).toBe('Bearer stored-pat')
})

test('an explicit token overrides the stored PAT', async () => {
  await patStorage.setValue('stored-pat')
  let seen: string | null = null
  globalThis.fetch = (async (req: Request) => {
    seen = req.headers.get('Authorization')
    return Response.json({ data: {} })
  }) as unknown as typeof fetch

  await githubFetch('query Q { viewer { login } }', {}, 'explicit-pat')
  expect(seen).toBe('Bearer explicit-pat')
})
