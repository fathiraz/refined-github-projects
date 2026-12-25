import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeBrowser } from 'wxt/testing/fake-browser'

type Handler = (message: { data: unknown }) => unknown
const handlers = vi.hoisted(() => new Map<string, Handler>())
vi.mock('@/lib/messages', () => ({
  onMessage: (name: string, handler: Handler) => void handlers.set(name, handler),
}))

import background from '@/entries/background'
import { patStorage, tokenMetaStorage } from '@/lib/storage'

// Placeholders, never a real credential.
const TOKEN = 'ghp_EXAMPLE0000'
const realFetch = globalThis.fetch

const call = (name: string, data?: unknown) => handlers.get(name)!({ data })
const fetchReturns = (res: Response) => {
  globalThis.fetch = (async () => res) as unknown as typeof fetch
}

let openOptionsPage: ReturnType<typeof vi.fn>

beforeEach(() => {
  handlers.clear()
  openOptionsPage = vi.fn(async () => {})
  fakeBrowser.runtime.openOptionsPage = openOptionsPage as never
  background.main()
})

afterEach(() => {
  globalThis.fetch = realFetch
  // `main()` registers an onInstalled listener each time; none may outlive its test.
  fakeBrowser.reset()
})

describe('the background worker', () => {
  it('opens the setup page on an openOptions message', async () => {
    await call('openOptions')
    expect(openOptionsPage).toHaveBeenCalledTimes(1)
  })

  it('answers a stored token with no saved meta as connected with no login, scopes or check time, and no token as null', async () => {
    // What a v1.5.0 upgrade looks like: local:pat is set, local:tokenMeta never was.
    await patStorage.setValue(TOKEN)
    await tokenMetaStorage.setValue(null)
    expect(await call('getTokenStatus')).toEqual({ login: '', scopes: null, checkedAt: 0 })

    await patStorage.setValue('')
    expect(await call('getTokenStatus')).toBeNull()
    await patStorage.setValue(null)
    expect(await call('getTokenStatus')).toBeNull()
  })

  it('stores the token and its login and parsed scopes only when GitHub accepts it', async () => {
    fetchReturns(
      Response.json(
        { data: { viewer: { login: 'example-user' } } },
        { headers: { 'x-oauth-scopes': 'repo, read:org ,project' } },
      ),
    )
    const accepted = (await call('validateToken', { token: TOKEN })) as { ok: boolean }
    expect(accepted.ok).toBe(true)
    expect(await patStorage.getValue()).toBe(TOKEN)
    expect(await tokenMetaStorage.getValue()).toMatchObject({
      login: 'example-user',
      scopes: ['repo', 'read:org', 'project'],
    })

    // A fine-grained token: GitHub sends no x-oauth-scopes header at all.
    fetchReturns(Response.json({ data: { viewer: { login: 'example-user' } } }))
    await call('validateToken', { token: TOKEN })
    expect((await tokenMetaStorage.getValue())?.scopes).toBeNull()

    await patStorage.setValue(null)
    await tokenMetaStorage.setValue(null)
    fetchReturns(new Response('', { status: 401 }))
    const rejected = (await call('validateToken', { token: TOKEN })) as { ok: boolean }
    expect(rejected.ok).toBe(false)
    expect(await patStorage.getValue()).toBeNull()
    expect(await tokenMetaStorage.getValue()).toBeNull()
  })

  it('opens the setup page on a first install and on no other install reason', async () => {
    await fakeBrowser.runtime.onInstalled.trigger({ reason: 'update' } as never)
    await fakeBrowser.runtime.onInstalled.trigger({ reason: 'browser_update' } as never)
    expect(openOptionsPage).not.toHaveBeenCalled()

    await fakeBrowser.runtime.onInstalled.trigger({ reason: 'install' } as never)
    expect(openOptionsPage).toHaveBeenCalledTimes(1)
  })
})
