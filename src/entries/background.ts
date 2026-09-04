import { defineBackground } from 'wxt/utils/define-background'
import { GithubError, classifyHttpError } from '@/lib/errors'
import { gql, serialize } from '@/lib/gql'
import { onMessage } from '@/lib/messages'
import { patStorage } from '@/lib/storage'

const VIEWER = 'query RgpViewer { viewer { login } }'

export default defineBackground(() => {
  onMessage('githubGraphql', ({ data }) => gql(data.query, data.variables))

  onMessage('validateToken', async ({ data }) => {
    let res: Response
    try {
      res = await fetch('https://api.github.com/graphql', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${data.token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ query: VIEWER, variables: {} }),
        signal: AbortSignal.timeout(30_000),
      })
    } catch (cause) {
      return { ok: false as const, error: serialize(new GithubError({ _tag: 'GithubNetworkError', cause })) }
    }

    if (!res.ok) {
      return {
        ok: false as const,
        error: serialize(
          classifyHttpError({
            status: res.status,
            message: `HTTP ${res.status}`,
            retryAfter: 0,
            rateLimitRemaining: null,
          }),
        ),
      }
    }

    const raw = res.headers.get('x-oauth-scopes')
    const body = (await res.json()) as { data?: { viewer?: { login?: string } } }

    await patStorage.setValue(data.token)

    return {
      ok: true as const,
      data: {
        login: body.data?.viewer?.login ?? '',
        scopes:
          raw === null
            ? null
            : raw
                .split(',')
                .map((s) => s.trim())
                .filter(Boolean),
      },
    }
  })
})
