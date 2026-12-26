import { afterEach, describe, expect, it, test, vi } from 'vitest'
import { GithubError } from '@/lib/errors'
import { decode, githubFetch, gql } from '@/lib/gql'
import { onMessage, sendMessage } from '@/lib/messages'
import { shouldRetry } from '@/lib/query-client'
import { patStorage } from '@/lib/storage'

const realFetch = globalThis.fetch
afterEach(() => {
  globalThis.fetch = realFetch
  vi.restoreAllMocks()
})

/** Every console method, silenced, so a test can read what would have been logged. */
function consoleCalls(): () => unknown[][] {
  const spies = (['debug', 'error', 'info', 'log', 'warn'] as const).map((m) =>
    vi.spyOn(console, m).mockImplementation(() => {}),
  )
  return () => spies.flatMap((s) => s.mock.calls)
}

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

describe('rate-limit classification', () => {
  const respondWith = (res: () => Response) => {
    globalThis.fetch = (async () => res()) as unknown as typeof fetch
  }

  it('a 403 with no rate-limit headers but a secondary-limit message holds for a minute', async () => {
    await patStorage.setValue('t')
    respondWith(
      () =>
        new Response(
          JSON.stringify({ message: 'You have exceeded a secondary rate limit. Please wait.' }),
          { status: 403 },
        ),
    )
    expect(await gql('q', {})).toMatchObject({
      ok: false,
      error: { _tag: 'GithubRateLimitError', retryAfter: 60 },
    })
  })

  it('a 200 whose errors[] says RATE_LIMITED is a rate limit, waiting until the reset', async () => {
    const now = Date.now()
    vi.spyOn(Date, 'now').mockReturnValue(now)
    const res = await decode(
      Response.json(
        { errors: [{ type: 'RATE_LIMITED', message: 'API rate limit exceeded for user.' }] },
        {
          headers: {
            'x-ratelimit-remaining': '0',
            'x-ratelimit-reset': String(Math.floor(now / 1000) + 120),
          },
        },
      ),
    )
    expect(res).toMatchObject({ ok: false, error: { _tag: 'GithubRateLimitError' } })
    if (!res.ok) expect(res.error.retryAfter).toBeGreaterThanOrEqual(119)
    if (!res.ok) expect(res.error.retryAfter).toBeLessThanOrEqual(120)
  })

  it('a 200 with a secondary-limit message and no headers holds for a minute', async () => {
    const res = await decode(
      Response.json({ errors: [{ message: 'You have triggered an abuse detection mechanism.' }] }),
    )
    expect(res).toMatchObject({
      ok: false,
      error: { _tag: 'GithubRateLimitError', retryAfter: 60 },
    })
  })

  it('a 403 or 429 with remaining 0 and no Retry-After waits until x-ratelimit-reset', async () => {
    await patStorage.setValue('t')
    const now = Date.now()
    vi.spyOn(Date, 'now').mockReturnValue(now)
    for (const status of [403, 429]) {
      respondWith(
        () =>
          new Response('', {
            status,
            headers: {
              'x-ratelimit-remaining': '0',
              'x-ratelimit-reset': String(Math.floor(now / 1000) + 900),
            },
          }),
      )
      const res = await gql('q', {})
      expect(res).toMatchObject({ ok: false, error: { _tag: 'GithubRateLimitError' } })
      if (!res.ok) expect(res.error.retryAfter).toBeGreaterThanOrEqual(899)
      if (!res.ok) expect(res.error.retryAfter).toBeLessThanOrEqual(900)
    }
  })

  it('a reset in the past falls back to a minute, and a far reset is capped at an hour', async () => {
    await patStorage.setValue('t')
    const now = Date.now()
    vi.spyOn(Date, 'now').mockReturnValue(now)
    for (const [offset, expected] of [
      [-30, 60],
      [86_400, 3600],
    ]) {
      respondWith(
        () =>
          new Response('', {
            status: 429,
            headers: {
              'x-ratelimit-remaining': '0',
              'x-ratelimit-reset': String(Math.floor(now / 1000) + offset),
            },
          }),
      )
      expect(await gql('q', {})).toMatchObject({ ok: false, error: { retryAfter: expected } })
    }
  })

  it('a garbage reset with no budget left falls back to a minute', async () => {
    await patStorage.setValue('t')
    respondWith(
      () =>
        new Response('', {
          status: 429,
          headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': 'soon' },
        }),
    )
    expect(await gql('q', {})).toMatchObject({ ok: false, error: { retryAfter: 60 } })
  })

  it('a GraphQL error whose message merely mentions abuse or a rate limit stays a GraphQL error', async () => {
    for (const message of [
      "Could not resolve to a Repository with the name 'example-org/anti-abuse'.",
      "Could not resolve to an Issue titled 'rate limit docs'.",
    ]) {
      const res = await decode(Response.json({ errors: [{ type: 'NOT_FOUND', message }] }))
      expect(res).toMatchObject({ ok: false, error: { _tag: 'GithubGraphQLError', message } })
    }
  })

  it('a RATE_LIMITED entry anywhere in errors[] is a rate limit', async () => {
    const res = await decode(
      Response.json({
        errors: [
          { type: 'NOT_FOUND', message: 'Could not resolve to a node.' },
          { type: 'RATE_LIMITED', message: 'API rate limit exceeded for user.' },
        ],
      }),
    )
    expect(res).toMatchObject({
      ok: false,
      error: { _tag: 'GithubRateLimitError', retryAfter: 60 },
    })
  })

  it('a plain 403 permission error stays a client error and is not retried', async () => {
    await patStorage.setValue('t')
    respondWith(
      () =>
        new Response(
          JSON.stringify({ message: 'Resource not accessible by personal access token' }),
          {
            status: 403,
            headers: { 'x-ratelimit-remaining': '4999' },
          },
        ),
    )
    const res = await gql('q', {})
    expect(res).toMatchObject({ ok: false, error: { _tag: 'GithubClientError', status: 403 } })
    if (!res.ok) expect(shouldRetry(0, new GithubError(res.error))).toBe(false)
  })

  it('a JSON 403 that names an org with "abuse" in its login stays a client error', async () => {
    await patStorage.setValue('t')
    respondWith(
      () =>
        new Response(
          JSON.stringify({
            message:
              'Although you appear to have the correct authorization credentials, the `anti-abuse-org` organization has an IP allow list enabled, and your IP address is not permitted to access this resource.',
          }),
          { status: 403 },
        ),
    )
    const res = await gql('q', {})
    expect(res).toMatchObject({ ok: false, error: { _tag: 'GithubClientError', status: 403 } })
    if (!res.ok) expect(shouldRetry(0, new GithubError(res.error))).toBe(false)
  })

  it.each([
    [
      'a JSON 403 saying the limit is already exceeded',
      JSON.stringify({ message: 'API rate limit already exceeded for user ID 1.' }),
    ],
    ['a plain-text 403 naming a secondary limit', 'You have exceeded a secondary rate limit.'],
  ])('%s is a rate limit', async (_, body) => {
    await patStorage.setValue('t')
    respondWith(() => new Response(body, { status: 403 }))
    expect(await gql('q', {})).toMatchObject({
      ok: false,
      error: { _tag: 'GithubRateLimitError', retryAfter: 60 },
    })
  })

  it('a 429 with Retry-After keeps its exact delay', async () => {
    await patStorage.setValue('t')
    respondWith(
      () =>
        new Response('', {
          status: 429,
          headers: { 'retry-after': '17', 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '1' },
        }),
    )
    expect(await gql('q', {})).toMatchObject({
      ok: false,
      error: { _tag: 'GithubRateLimitError', retryAfter: 17 },
    })
  })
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

test('every GitHub call carries an abort signal', async () => {
  await patStorage.setValue('t')
  let init: RequestInit | undefined
  globalThis.fetch = (async (_input: unknown, i?: RequestInit) => {
    init = i
    return Response.json({ data: {} })
  }) as unknown as typeof fetch

  await gql('query{viewer{login}}', {})
  expect(init?.signal).toBeInstanceOf(AbortSignal)
})

test('a body that times out is a network error, not a decode error', async () => {
  await patStorage.setValue('t')
  globalThis.fetch = (async () => ({
    ok: true,
    status: 200,
    headers: new Headers(),
    json: () => Promise.reject(new DOMException('timed out', 'TimeoutError')),
  })) as unknown as typeof fetch

  expect(await gql('q', {})).toMatchObject({ ok: false, error: { _tag: 'GithubNetworkError' } })
})

test('githubFetch injects the stored PAT', async () => {
  await patStorage.setValue('stored-pat')
  let seen: string | null = null
  globalThis.fetch = (async (_input: unknown, init?: RequestInit) => {
    seen = new Headers(init?.headers).get('Authorization')
    return Response.json({ data: {} })
  }) as unknown as typeof fetch

  await gql('query Q { viewer { login } }', {})
  expect(seen).toBe('Bearer stored-pat')
})

test('an explicit token overrides the stored PAT', async () => {
  await patStorage.setValue('stored-pat')
  let seen: string | null = null
  globalThis.fetch = (async (_input: unknown, init?: RequestInit) => {
    seen = new Headers(init?.headers).get('Authorization')
    return Response.json({ data: {} })
  }) as unknown as typeof fetch

  await githubFetch('query Q { viewer { login } }', {}, 'explicit-pat')
  expect(seen).toBe('Bearer explicit-pat')
})

// A placeholder, never a real credential.
const TOKEN = 'ghp_EXAMPLE0000'

describe('the token stays local', () => {
  const failures: [string, () => Response][] = [
    [
      'a network error',
      () => {
        throw new TypeError('Failed to fetch')
      },
    ],
    ['a 401', () => new Response('', { status: 401 })],
    [
      'a 403 with Retry-After',
      () => new Response('', { status: 403, headers: { 'retry-after': '60' } }),
    ],
    ['a GraphQL error', () => Response.json({ errors: [{ message: 'Field does not exist' }] })],
  ]

  it.each(failures)(
    'the token never appears in a log or a result on %s',
    async (_name, respond) => {
      await patStorage.setValue(TOKEN)
      const urls: string[] = []
      globalThis.fetch = (async (input: string) => {
        urls.push(input)
        return respond()
      }) as unknown as typeof fetch
      const logged = consoleCalls()

      // The stored token (every bulk write) and an explicit one (validateToken).
      const results = [
        await gql('query Q { viewer { login } }', {}),
        await githubFetch('query Q { viewer { login } }', {}, TOKEN),
      ]

      expect(JSON.stringify(results)).not.toContain(TOKEN)
      expect(JSON.stringify(logged())).not.toContain(TOKEN)
      expect(urls).toEqual(['https://api.github.com/graphql', 'https://api.github.com/graphql'])
    },
  )

  it('the token never appears in a log or a result through messaging', async () => {
    const logged = consoleCalls()
    const off = onMessage('validateToken', () => ({
      ok: true as const,
      data: { login: 'example-user', scopes: null, checkedAt: 0 },
    }))
    const reply = await sendMessage('validateToken', { token: TOKEN })
    off()

    expect(reply).toMatchObject({ ok: true })
    expect(JSON.stringify(reply)).not.toContain(TOKEN)
    expect(JSON.stringify(logged())).not.toContain(TOKEN)
  })
})

test('a request that hangs for 30 seconds fails as a network error, once, and is not retried', async () => {
  await patStorage.setValue('t')
  vi.useFakeTimers()
  try {
    // Fake timers do not drive the platform's own AbortSignal.timeout, so build
    // an equivalent signal on the (faked) setTimeout.
    vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) => {
      const c = new AbortController()
      setTimeout(() => c.abort(new DOMException('timed out', 'TimeoutError')), ms)
      return c.signal
    })
    let sent = 0
    globalThis.fetch = ((_input: unknown, init?: RequestInit) => {
      sent++
      return new Promise((_resolve, reject) =>
        init?.signal?.addEventListener('abort', () => reject(init.signal?.reason)),
      )
    }) as unknown as typeof fetch
    let settled: Awaited<ReturnType<typeof gql>> | undefined
    const pending = gql('query Q { viewer { login } }', {}).then((r) => (settled = r))

    await vi.advanceTimersByTimeAsync(29_999)
    expect(settled).toBeUndefined()
    await vi.advanceTimersByTimeAsync(2)
    await pending

    expect(settled?.ok).toBe(false)
    if (!settled || settled.ok) throw new Error('expected a failure')
    expect(settled.error._tag).toBe('GithubNetworkError')
    expect(sent).toBe(1)
    expect(shouldRetry(0, new GithubError(settled.error))).toBe(false)
  } finally {
    vi.useRealTimers()
  }
})
