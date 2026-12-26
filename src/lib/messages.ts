import { defineExtensionMessaging } from '@webext-core/messaging'
import type { GithubError } from '@/lib/errors'

export interface SerializedGithubError {
  _tag: GithubError['_tag']
  message: string
  status?: number
  retryAfter?: number
}

export type GqlResult<T> = { ok: true; data: T } | { ok: false; error: SerializedGithubError }

export interface TokenInfo {
  login: string
  /** null when the PAT is fine-grained — GitHub omits x-oauth-scopes for those. */
  scopes: string[] | null
  checkedAt: number
}

export interface ProtocolMap {
  githubGraphql(input: { query: string; variables: Record<string, unknown> }): GqlResult<unknown>
  validateToken(input: { token: string }): GqlResult<TokenInfo>
  getTokenStatus(): TokenInfo | null
  clearToken(): void
  openOptions(): void
}

const messaging = defineExtensionMessaging<ProtocolMap>()

export const onMessage = messaging.onMessage

/** Chrome stops an idle service worker, and waking it takes 100-300 ms: a message sent in that
 *  gap fails with one of these instead of reaching the background. */
const isWaking = (err: unknown): boolean => {
  const text = err instanceof Error ? err.message : String(err)
  return (
    text.includes('Could not establish connection') || text.includes('Receiving end does not exist')
  )
}

type Send = typeof messaging.sendMessage

/** `messaging.sendMessage`, retried once after 300 ms when the service worker was still waking.
 *  The library's overloaded generic signature cannot be forwarded through a rest wrapper, so the
 *  arguments pass through untyped and the result is typed as the original. */
export const sendMessage = (async (...args: unknown[]) => {
  const send = messaging.sendMessage as (...a: unknown[]) => Promise<unknown>
  try {
    return await send(...args)
  } catch (err) {
    if (!isWaking(err)) throw err
    await new Promise((resolve) => setTimeout(resolve, 300))
    return send(...args)
  }
}) as Send
