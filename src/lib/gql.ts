import {
  GithubDecodeError,
  GithubGraphQLError,
  GithubNetworkError,
  classifyHttpError,
  type GithubError,
} from '@/lib/errors'
import type { GqlResult, SerializedGithubError } from '@/lib/messages'
import { patStorage } from '@/lib/storage'

const ENDPOINT = 'https://api.github.com/graphql'
const TIMEOUT_MS = 30_000

function numericHeader(raw: string | null): number {
  const n = Number(raw)
  return Number.isFinite(n) ? n : 0
}

export function serialize(err: GithubError): SerializedGithubError {
  return {
    _tag: err._tag,
    message: err.message,
    status: 'status' in err ? (err.status as number) : undefined,
    retryAfter: 'retryAfter' in err ? (err.retryAfter as number) : undefined,
  }
}

/** Background-only. Returns errors as data so they survive the message boundary. */
export async function gql<T = unknown>(
  query: string,
  variables: Record<string, unknown>,
  token?: string,
): Promise<GqlResult<T>> {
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
    return { ok: false, error: serialize(new GithubNetworkError({ cause })) }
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

  let body: { data?: unknown; errors?: { message: string }[] }
  try {
    body = (await res.json()) as typeof body
  } catch (cause) {
    return {
      ok: false,
      error: serialize(new GithubDecodeError({ message: 'Bad GraphQL response', cause })),
    }
  }

  if (body.errors?.length) {
    return {
      ok: false,
      error: serialize(new GithubGraphQLError({ message: body.errors[0].message })),
    }
  }

  return { ok: true, data: body.data as T }
}
