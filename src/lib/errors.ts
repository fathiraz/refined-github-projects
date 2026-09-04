// ─── GitHub-domain error ─────────────────────────────────────────────────────
// One Error carrying a literal `_tag`. Use `classifyHttpError` to map an HTTP
// status onto the right tag when constructing a failure from a non-OK Response.
// Callers narrow on `_tag`; DevTools renders a usable stack because `name` is
// set from the tag.

export type GithubErrorTag =
  | 'GithubAuthError'
  | 'GithubRateLimitError'
  | 'GithubServerError'
  | 'GithubClientError'
  | 'GithubGraphQLError'
  | 'GithubNetworkError'
  | 'GithubDecodeError'

export class GithubError extends Error {
  readonly _tag: GithubErrorTag
  readonly status?: number
  readonly retryAfter: number

  constructor(args: {
    readonly _tag: GithubErrorTag
    readonly message?: string
    readonly status?: number
    readonly retryAfter?: number
    readonly cause?: unknown
  }) {
    super(args.message ?? (args.cause instanceof Error ? args.cause.message : String(args.cause)))
    this.name = args._tag
    this._tag = args._tag
    this.status = args.status
    this.retryAfter = args.retryAfter ?? 0
    this.cause = args.cause
  }
}

// ─── Classifier ──────────────────────────────────────────────────────────────
/**
 * Map an HTTP `status` (and optional rate-limit headers) onto the appropriate
 * tagged error variant. Use from the GraphQL client when constructing a
 * failure from a non-OK Response. Replaces hand-rolled
 * `if (status === 403 || status === 429) ...` chains across the codebase.
 */
export function classifyHttpError(args: {
  status: number
  message: string
  retryAfter: number
  rateLimitRemaining?: number | null
}): GithubError {
  const { status, message } = args

  if (status === 401) return new GithubError({ _tag: 'GithubAuthError', message })
  if (status === 429) return new GithubError({ ...args, _tag: 'GithubRateLimitError' })

  // GitHub returns 403 for two unrelated reasons:
  //   - secondary rate limits / abuse detection (X-RateLimit-Remaining=0)
  //   - permission errors (token lacks scope, repo locked, ...)
  // we surface them as different tagged variants so the retry path only
  // re-fires on actual rate limits and the UI can show the correct
  // message for permission failures.
  if (status === 403) {
    return args.rateLimitRemaining === 0
      ? new GithubError({ ...args, _tag: 'GithubRateLimitError' })
      : new GithubError({ _tag: 'GithubClientError', status, message })
  }

  if (status >= 500 && status < 600)
    return new GithubError({ _tag: 'GithubServerError', status, message })

  return new GithubError({ _tag: 'GithubClientError', status, message })
}
