import { useEffect, useState } from 'react'
import { sendMessage, type TokenInfo } from '@/lib/messages'
import { popupView, type PopupView } from '@/lib/popup-state'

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
}

export function useToken(): UseToken {
  const [info, setInfo] = useState<TokenInfo | null>(null)
  const [ready, setReady] = useState(false)
  const [editing, setEditing] = useState(false)
  const [token, setToken] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [showToken, setShowToken] = useState(false)

  useEffect(() => {
    void sendMessage('getTokenStatus', undefined).then((status) => {
      setInfo(status)
      setReady(true)
    })
  }, [])

  async function validate() {
    setBusy(true)
    setError(null)
    const res = await sendMessage('validateToken', { token })
    setBusy(false)
    if (res.ok) {
      setInfo(res.data)
      setToken('')
      setEditing(false)
      setShowToken(false)
    } else {
      setError(res.error.message)
    }
  }

  async function disconnect() {
    await sendMessage('clearToken', undefined)
    setInfo(null)
    setToken('')
    setError(null)
    setEditing(false)
    setShowToken(false)
  }

  function changeToken() {
    setEditing(true)
    setToken('')
    setError(null)
    setShowToken(false)
  }

  function editToken(value: string) {
    setToken(value)
    if (error) setError(null)
  }

  return {
    view: popupView({ ready, info, editing, busy, error, token }),
    info,
    error,
    token,
    showToken,
    editToken,
    toggleReveal: () => setShowToken((v) => !v),
    validate,
    disconnect,
    changeToken,
  }
}
