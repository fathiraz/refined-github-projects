import { defineBackground } from 'wxt/utils/define-background'
import { gql, githubFetch } from '@/lib/gql'
import { onMessage } from '@/lib/messages'
import { patStorage } from '@/lib/storage'

const VIEWER = 'query RgpViewer { viewer { login } }'

export default defineBackground(() => {
  onMessage('githubGraphql', ({ data }) => gql(data.query, data.variables))

  onMessage('validateToken', async ({ data }) => {
    const fetched = await githubFetch(VIEWER, {}, data.token)
    if (!fetched.ok) return fetched

    const raw = fetched.res.headers.get('x-oauth-scopes')
    const body = (await fetched.res.json()) as { data?: { viewer?: { login?: string } } }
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
