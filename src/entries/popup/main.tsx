import { BaseStyles, Button, Flash, FormControl, TextInput } from '@primer/react'
import { ThemeProvider } from '@primer/react/next'
import { useState } from 'react'
import { createRoot } from 'react-dom/client'
import { sendMessage, type TokenInfo } from '@/lib/messages'

const REQUIRED = ['repo', 'project']

function Popup() {
  const [token, setToken] = useState('')
  const [busy, setBusy] = useState(false)
  const [info, setInfo] = useState<TokenInfo | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function validate() {
    setBusy(true)
    setError(null)
    const res = await sendMessage('validateToken', { token })
    setBusy(false)
    if (res.ok) setInfo(res.data)
    else setError(res.error.message)
  }

  return (
    <ThemeProvider colorMode="auto">
      <BaseStyles>
        <div style={{ width: 320, padding: 16 }}>
          <FormControl>
            <FormControl.Label>GitHub personal access token</FormControl.Label>
            <TextInput
              type="password"
              block
              value={token}
              onChange={(e) => setToken(e.target.value)}
              placeholder="ghp_…"
            />
          </FormControl>

          <Button variant="primary" block disabled={busy || token.length === 0} onClick={validate}>
            {busy ? 'Checking…' : 'Connect'}
          </Button>

          {error ? <Flash variant="danger">{error}</Flash> : null}

          {info ? (
            <Flash
              variant={
                info.scopes === null || REQUIRED.every((s) => info.scopes?.includes(s))
                  ? 'success'
                  : 'warning'
              }
            >
              Connected as {info.login}.{' '}
              {info.scopes === null
                ? 'Fine-grained token — scopes cannot be introspected.'
                : REQUIRED.map((s) => `${info.scopes?.includes(s) ? '✓' : '!'} ${s}`).join('  ')}
            </Flash>
          ) : null}
        </div>
      </BaseStyles>
    </ThemeProvider>
  )
}

createRoot(document.getElementById('root')!).render(<Popup />)
