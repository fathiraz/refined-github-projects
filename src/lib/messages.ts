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
}

export const { sendMessage, onMessage } = defineExtensionMessaging<ProtocolMap>()
