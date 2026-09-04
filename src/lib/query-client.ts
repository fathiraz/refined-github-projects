import { QueryClient } from '@tanstack/react-query'
import {
  GithubAuthError,
  GithubClientError,
  GithubDecodeError,
  GithubGraphQLError,
  GithubNetworkError,
  GithubRateLimitError,
  GithubServerError,
  type GithubError,
} from '@/lib/errors'
import { sendMessage, type SerializedGithubError } from '@/lib/messages'

const MAX_ATTEMPTS = 3

export function rehydrate(e: SerializedGithubError): GithubError {
  const base = { message: e.message }
  switch (e._tag) {
    case 'GithubAuthError':
      return new GithubAuthError(base)
    case 'GithubRateLimitError':
      return new GithubRateLimitError({ ...base, status: e.status ?? 403, retryAfter: e.retryAfter ?? 0 })
    case 'GithubServerError':
      return new GithubServerError({ ...base, status: e.status ?? 500 })
    case 'GithubClientError':
      return new GithubClientError({ ...base, status: e.status ?? 400 })
    case 'GithubGraphQLError':
      return new GithubGraphQLError(base)
    case 'GithubDecodeError':
      return new GithubDecodeError(base)
    default:
      return new GithubNetworkError({ cause: new Error(e.message) })
  }
}

export function shouldRetry(failureCount: number, error: unknown): boolean {
  return error instanceof GithubRateLimitError && failureCount < MAX_ATTEMPTS - 1
}

/** Server's mandated window first, then jitter so clients don't resynchronise. */
export function retryDelayMs(attempt: number, error: unknown): number {
  const mandated =
    error instanceof GithubRateLimitError && error.retryAfter > 0 ? error.retryAfter * 1000 : 0
  return mandated + 1000 * 2 ** attempt * (0.8 + 0.4 * Math.random())
}

/** Content-script side. Throws a real GithubError so retry policy can inspect it. */
export async function request<T>(
  query: string,
  variables: Record<string, unknown> = {},
): Promise<T> {
  const res = await sendMessage('githubGraphql', { query, variables })
  if (!res.ok) throw rehydrate(res.error)
  return res.data as T
}

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: shouldRetry, retryDelay: retryDelayMs, staleTime: 5 * 60_000 },
    mutations: { retry: shouldRetry, retryDelay: retryDelayMs },
  },
})
