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

/** The one place that decides what counts as a rate limit, so the retry policy
 *  and the write queue's wait cannot disagree. */
export function isRateLimit(error: unknown): error is GithubError {
  return error instanceof GithubError && error._tag === 'GithubRateLimitError'
}

/** A headerless 403 limit: JSON can name an org, so only its message, anchored; else loosely. */
export function rateLimitBody(body: string): boolean {
  try {
    return RATE_LIMIT_MESSAGE.test(`${(JSON.parse(body) as { message?: unknown } | null)?.message}`)
  } catch {
    return /rate limit|abuse/i.test(body)
  }
}

/** GitHub's own wording at the start of a GraphQL error message. Anchored, because a message
 *  can quote user content (a repository named anti-abuse). */
export const RATE_LIMIT_MESSAGE =
  /^(?:you have exceeded a (?:secondary )?rate limit|api rate limit (?:already )?exceeded|you have triggered an abuse detection mechanism)/i

interface RateLimitHeaders {
  retryAfter: number
  rateLimitRemaining?: number | null
  /** `x-ratelimit-reset`, epoch seconds. */
  rateLimitReset?: number | null
}

/**
 * How long GitHub's docs say to wait, in seconds: the `retry-after` header;
 * else, with no budget left, until `x-ratelimit-reset` (never negative,
 * capped at an hour); else at least a minute.
 */
export function rateLimitWait(h: RateLimitHeaders): number {
  if (h.retryAfter > 0) return h.retryAfter
  // A reset already past, or not a time at all, says nothing: wait the minute.
  if (h.rateLimitRemaining === 0 && h.rateLimitReset != null && h.rateLimitReset > 0) {
    const wait = Math.ceil(h.rateLimitReset - Date.now() / 1000)
    if (wait > 0) return Math.min(3600, wait)
  }
  return 60
}

// ─── Classifier ──────────────────────────────────────────────────────────────
/**
 * Map an HTTP `status` (and optional rate-limit headers) onto the appropriate
 * tagged error variant. Use from the GraphQL client when constructing a
 * failure from a non-OK Response. Replaces hand-rolled
 * `if (status === 403 || status === 429) ...` chains across the codebase.
 */
export function classifyHttpError(
  args: RateLimitHeaders & {
    status: number
    message: string
    /** The 403 body read as a secondary rate limit (`rateLimitBody`). */
    rateLimitText?: boolean
  },
): GithubError {
  const { status, message } = args
  const limited = () =>
    new GithubError({
      _tag: 'GithubRateLimitError',
      status,
      message,
      retryAfter: rateLimitWait(args),
    })

  if (status === 401) return new GithubError({ _tag: 'GithubAuthError', message })
  if (status === 429) return limited()

  // GitHub returns 403 for two unrelated reasons:
  //   - secondary rate limits / abuse detection (X-RateLimit-Remaining=0, a
  //     Retry-After, or neither header and a body that says so)
  //   - permission errors (token lacks scope, repo locked, ...)
  // we surface them as different tagged variants so the retry path only
  // re-fires on actual rate limits and the UI can show the correct
  // message for permission failures. A bare 403 stays a permission failure.
  if (status === 403) {
    return args.rateLimitRemaining === 0 || args.retryAfter > 0 || args.rateLimitText
      ? limited()
      : new GithubError({ _tag: 'GithubClientError', status, message })
  }

  if (status >= 500 && status < 600)
    return new GithubError({ _tag: 'GithubServerError', status, message })

  return new GithubError({ _tag: 'GithubClientError', status, message })
}
