import { GithubError, classifyHttpError } from '@/lib/errors'
import type { GqlResult, SerializedGithubError } from '@/lib/messages'
import { patStorage } from '@/lib/storage'

const ENDPOINT = 'https://api.github.com/graphql'
const TIMEOUT_MS = 30_000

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
  const pat = token ?? (await patStorage.getValue())

  let res: Response
  try {
    res = await fetch(ENDPOINT, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${pat ?? ''}`,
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

/** Background-only. Returns errors as data so they survive the message boundary. */
export async function gql<T = unknown>(
  query: string,
  variables: Record<string, unknown>,
): Promise<GqlResult<T>> {
  const fetched = await githubFetch(query, variables)
  if (!fetched.ok) return fetched

  let body: GraphQLBody
  try {
    body = (await fetched.res.json()) as GraphQLBody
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
