import { QueryClient, type MutationOptions } from '@tanstack/react-query'
import { GithubError } from '@/lib/errors'
import { sendMessage, type GqlResult } from '@/lib/messages'

const MAX_ATTEMPTS = 3

function isRateLimit(error: unknown): error is GithubError {
  return error instanceof GithubError && error._tag === 'GithubRateLimitError'
}

export function shouldRetry(failureCount: number, error: unknown): boolean {
  return isRateLimit(error) && failureCount < MAX_ATTEMPTS - 1
}

/** Server's mandated window first, then jitter so clients don't resynchronise. */
export function retryDelayMs(attempt: number, error: unknown): number {
  const mandated = isRateLimit(error) && error.retryAfter > 0 ? error.retryAfter * 1000 : 0
  return mandated + 1000 * 2 ** attempt * (0.8 + 0.4 * Math.random())
}

/** Errors-as-data become a real `GithubError` here, so `shouldRetry` and
 *  `retryDelayMs` can inspect `_tag` and `retryAfter`. */
export function unwrap<T>(res: GqlResult<T>): T {
  if (!res.ok) throw new GithubError(res.error)
  return res.data
}

/** Content-script side. Throws a real GithubError so retry policy can inspect it. */
export async function request<T>(
  query: string,
  variables: Record<string, unknown> = {},
): Promise<T> {
  return unwrap(await sendMessage('githubGraphql', { query, variables })) as T
}

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: shouldRetry, retryDelay: retryDelayMs, staleTime: 5 * 60_000 },
    mutations: { retry: shouldRetry, retryDelay: retryDelayMs },
  },
})

/** Run a write through the mutation cache so retry / Retry-After live with queries. */
export function executeGithubMutation<
  TVariables,
>(
  options: MutationOptions<unknown, Error, TVariables>,
  variables: TVariables,
): Promise<unknown> {
  return queryClient
    .getMutationCache()
    .build(queryClient, {
      retry: shouldRetry,
      retryDelay: retryDelayMs,
      ...options,
    })
    .execute(variables)
}
