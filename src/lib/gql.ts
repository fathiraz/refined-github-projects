import {
  GithubError,
  RATE_LIMIT_MESSAGE,
  RATE_LIMIT_TEXT,
  classifyHttpError,
  rateLimitWait,
} from '@/lib/errors'
import type { GqlResult, SerializedGithubError } from '@/lib/messages'
import { patStorage } from '@/lib/storage'

const TIMEOUT_MS = 30_000

interface GraphQLBody {
  data?: unknown
  errors?: { message: string; type?: string }[]
}

function numericHeader(raw: string | null): number {
  const n = Number(raw)
  return Number.isFinite(n) ? n : 0
}

function rateLimitHeaders(headers: Headers) {
  const remaining = headers.get('x-ratelimit-remaining')
  const reset = headers.get('x-ratelimit-reset')
  return {
    retryAfter: numericHeader(headers.get('retry-after')),
    rateLimitRemaining: remaining === null ? null : numericHeader(remaining),
    rateLimitReset: reset === null ? null : numericHeader(reset),
  }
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
    // No retry here: query-client.ts owns Retry-After so the content script can
    // render the paused countdown. HTTP errors are classified below, not thrown.
    // `AbortSignal.timeout` also bounds the body read (`decode`), so a stalled
    // response cannot hold the single-slot write queue open.
    res = await fetch('https://api.github.com/graphql', {
      method: 'POST',
      headers: {
        // An explicit token (validateToken, checking a PAT not yet saved) wins.
        Authorization: `Bearer ${token ?? (await patStorage.getValue()) ?? ''}`,
        'Content-Type': 'application/json',
        'GitHub-Feature-Request': 'ProjectV2',
      },
      body: JSON.stringify({ query, variables }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
  } catch (cause) {
    return { ok: false, error: serialize(new GithubError({ _tag: 'GithubNetworkError', cause })) }
  }

  if (!res.ok) {
    // A secondary limit can arrive as a 403 with neither header; only its body says so.
    const body = res.status === 403 ? await res.text().catch(() => '') : ''
    return {
      ok: false,
      error: serialize(
        classifyHttpError({
          status: res.status,
          message: `HTTP ${res.status}`,
          ...rateLimitHeaders(res.headers),
          rateLimitText: RATE_LIMIT_TEXT.test(body),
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
    // The deadline fired while the body was still arriving: the call hung, the
    // payload was not malformed.
    if (
      cause instanceof DOMException &&
      (cause.name === 'TimeoutError' || cause.name === 'AbortError')
    ) {
      return { ok: false, error: serialize(new GithubError({ _tag: 'GithubNetworkError', cause })) }
    }
    return {
      ok: false,
      error: serialize(
        new GithubError({ _tag: 'GithubDecodeError', message: 'Bad GraphQL response', cause }),
      ),
    }
  }

  if (body.errors?.length) {
    // GitHub also answers a rate limit with a 200 and an errors[] entry, not always the first.
    const limited = body.errors.find(
      (e) => e.type === 'RATE_LIMITED' || RATE_LIMIT_MESSAGE.test(e.message),
    )
    if (limited) {
      return {
        ok: false,
        error: serialize(
          new GithubError({
            _tag: 'GithubRateLimitError',
            message: limited.message,
            status: res.status,
            retryAfter: rateLimitWait(rateLimitHeaders(res.headers)),
          }),
        ),
      }
    }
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
