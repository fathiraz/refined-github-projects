import { browser } from 'wxt/browser'
import { defineBackground } from 'wxt/utils/define-background'
import { decode, gql, githubFetch } from '@/lib/gql'
import { onMessage, type TokenInfo } from '@/lib/messages'
import { patStorage, tokenMetaStorage } from '@/lib/storage'

const VIEWER = 'query RgpViewer { viewer { login } }'

export default defineBackground(() => {
  browser.runtime.onInstalled.addListener(({ reason }) => {
    if (reason === 'install') void browser.runtime.openOptionsPage()
  })

  onMessage('githubGraphql', ({ data }) => gql(data.query, data.variables))

  onMessage('validateToken', async ({ data }) => {
    const fetched = await githubFetch(VIEWER, {}, data.token)
    if (!fetched.ok) return fetched

    const raw = fetched.res.headers.get('x-oauth-scopes')
    const body = await decode<{ viewer?: { login?: string } } | null>(fetched.res)
    if (!body.ok) return body

    const info: TokenInfo = {
      login: body.data?.viewer?.login ?? '',
      scopes:
        raw === null
          ? null
          : raw
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean),
      checkedAt: Date.now(),
    }
    await patStorage.setValue(data.token)
    await tokenMetaStorage.setValue(info)
    return { ok: true as const, data: info }
  })

  onMessage('getTokenStatus', async () => {
    const pat = await patStorage.getValue()
    if (!pat) return null
    return (await tokenMetaStorage.getValue()) ?? { login: '', scopes: null, checkedAt: 0 }
  })

  onMessage('openOptions', () => browser.runtime.openOptionsPage())

  onMessage('clearToken', async () => {
    await patStorage.setValue(null)
    await tokenMetaStorage.setValue(null)
  })
})
