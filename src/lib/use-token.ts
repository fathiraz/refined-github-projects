import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { sendMessage, type TokenInfo } from '@/lib/messages'
import { popupView, type PopupView } from '@/lib/popup-state'
import { unwrap } from '@/lib/query-client'

export interface UseToken {
  view: PopupView
  info: TokenInfo | null
  error: string | null
  token: string
  showToken: boolean
  /** Typing clears a stale rejection, so `rejected` → `cold` on the next keystroke. */
  editToken: (value: string) => void
  toggleReveal: () => void
  validate: () => Promise<void>
  disconnect: () => Promise<void>
  changeToken: () => void
  askDisconnect: () => void
  cancelDisconnect: () => void
}

/** The one token-status read: the popup, the setup page and the in-page nudge share its key and function. */
export const tokenStatusQuery = {
  queryKey: ['tokenStatus'],
  queryFn: () => sendMessage('getTokenStatus', undefined),
}

const TOKEN_STATUS = tokenStatusQuery.queryKey

export function useToken(): UseToken {
  const client = useQueryClient()
  const [editing, setEditing] = useState(false)
  const [token, setToken] = useState('')
  const [showToken, setShowToken] = useState(false)
  const [confirming, setConfirming] = useState(false)

  function resetForm() {
    setToken('')
    setEditing(false)
    setShowToken(false)
    setConfirming(false)
  }

  const status = useQuery(tokenStatusQuery)

  // `retry: false`: a token check is a foreground action the user is watching,
  // and the shared client's rate-limit retry would leave the popup sitting on
  // "Validating…" for the whole Retry-After window.
  const validation = useMutation({
    retry: false,
    mutationFn: async () => unwrap(await sendMessage('validateToken', { token })),
    onSuccess: (info) => {
      client.setQueryData(TOKEN_STATUS, info)
      resetForm()
    },
  })

  const info = status.data ?? null
  const error = validation.error?.message ?? null

  return {
    view: popupView({
      ready: !status.isPending,
      info,
      editing,
      busy: validation.isPending,
      error,
      confirming,
      token,
    }),
    info,
    error,
    token,
    showToken,
    editToken: (value: string) => {
      setToken(value)
      // Typing clears a stale rejection, so `rejected` → `cold`.
      if (validation.error) validation.reset()
    },
    toggleReveal: () => setShowToken((v) => !v),
    // `mutateAsync` rejects on failure; the message is already on screen via
    // `validation.error`, so swallow it rather than surface an unhandled one.
    validate: async () => {
      await validation.mutateAsync().catch(() => {})
    },
    // Not a `useMutation`: `clearToken` only clears storage, and nothing reads
    // an `isPending`/`error` for it — `PopupInput` has no disconnecting flag.
    disconnect: async () => {
      await sendMessage('clearToken', undefined)
      client.setQueryData(TOKEN_STATUS, null)
      validation.reset()
      resetForm()
    },
    changeToken: () => {
      setEditing(true)
      setToken('')
      validation.reset()
      setShowToken(false)
      setConfirming(false)
    },
    askDisconnect: () => setConfirming(true),
    cancelDisconnect: () => setConfirming(false),
  }
}
