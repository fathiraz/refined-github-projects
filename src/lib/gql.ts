import ky from 'ky'
import { GithubError, classifyHttpError } from '@/lib/errors'
import type { GqlResult, SerializedGithubError } from '@/lib/messages'
import { patStorage } from '@/lib/storage'

const TIMEOUT_MS = 30_000

const api = ky.create({
  prefix: 'https://api.github.com',
  timeout: TIMEOUT_MS,
  // Classify ourselves — keep Retry-After / rate-limit headers readable.
  throwHttpErrors: false,
  // AGENTS.md §1: the HTTP layer never retries. query-client.ts owns
  // Retry-After so the content script can render the paused countdown.
  retry: 0,
  headers: { 'GitHub-Feature-Request': 'ProjectV2' },
  hooks: {
    beforeRequest: [
      // ky 2.x hands hooks a single state object, not a positional request.
      async ({ request }) => {
        // An explicit token (validateToken, checking a PAT not yet saved)
        // is already on the request and wins.
        if (request.headers.has('Authorization')) return
        const pat = await patStorage.getValue()
        request.headers.set('Authorization', `Bearer ${pat ?? ''}`)
      },
    ],
  },
})

interface GraphQLBody {
  data?: unknown
  errors?: { message: string }[]
}

function numericHeader(raw: string | null): number {
  const n = Number(raw)
  return Number.isFinite(n) ? n : 0
}

export function serialize(err: GithubError): SerializedGithubError {
  const { _tag, message, status, retryAfter } = err
  return { _tag, message, status, retryAfter }
}

/**
 * The shared half of every GitHub GraphQL call: PAT injection, the endpoint,
 * the 30s deadline, and HTTP classification. Returns the raw `Response` so
 * callers can read their own headers — `validateToken` needs `x-oauth-scopes`.
 */
export async function githubFetch(
  query: string,
  variables: Record<string, unknown>,
  token?: string,
): Promise<{ ok: true; res: Response } | { ok: false; error: SerializedGithubError }> {
  let res: Response
  try {
    res = await api.post('graphql', {
      json: { query, variables },
      headers: token === undefined ? undefined : { Authorization: `Bearer ${token}` },
    })
  } catch (cause) {
    return { ok: false, error: serialize(new GithubError({ _tag: 'GithubNetworkError', cause })) }
  }

  if (!res.ok) {
    const remaining = res.headers.get('x-ratelimit-remaining')
    return {
      ok: false,
      error: serialize(
        classifyHttpError({
          status: res.status,
          message: `HTTP ${res.status}`,
          retryAfter: numericHeader(res.headers.get('retry-after')),
          rateLimitRemaining: remaining === null ? null : numericHeader(remaining),
        }),
      ),
    }
  }

  return { ok: true, res }
}

/**
 * The body half of a GraphQL response: JSON decode, then the `errors[]`
 * branch. Shared with `validateToken`, which needs a header off the raw
 * `Response` and so cannot go through `gql()` — before this existed it
 * re-implemented the decode and skipped `serialize`, throwing raw across
 * the message boundary.
 */
export async function decode<T = unknown>(res: Response): Promise<GqlResult<T>> {
  let body: GraphQLBody
  try {
    body = (await res.json()) as GraphQLBody
  } catch (cause) {
    return {
      ok: false,
      error: serialize(
        new GithubError({ _tag: 'GithubDecodeError', message: 'Bad GraphQL response', cause }),
      ),
    }
  }

  if (body.errors?.length) {
    return {
      ok: false,
      error: serialize(
        new GithubError({ _tag: 'GithubGraphQLError', message: body.errors[0].message }),
      ),
    }
  }

  return { ok: true, data: body.data as T }
}

/** Background-only. Returns errors as data so they survive the message boundary. */
export async function gql<T = unknown>(
  query: string,
  variables: Record<string, unknown>,
): Promise<GqlResult<T>> {
  const fetched = await githubFetch(query, variables)
  return fetched.ok ? decode<T>(fetched.res) : fetched
}
