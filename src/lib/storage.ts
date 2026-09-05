import { storage } from 'wxt/utils/storage'

/** Read only inside the background worker. Never crosses into page context. */
export const patStorage = storage.defineItem<string | null>('local:pat', {
  fallback: null,
})

export const tokenMetaStorage = storage.defineItem<{
  login: string
  scopes: string[] | null
  checkedAt: number
} | null>('local:tokenMeta', { fallback: null })
