import { AlertIcon, CheckIcon, DotFillIcon, EyeClosedIcon, EyeIcon } from '@primer/octicons-react'
import { BaseStyles, Button, Flash, FormControl, TextInput } from '@primer/react'
import { ThemeProvider } from '@primer/react/next'
import { createRoot } from 'react-dom/client'
import { REQUIRED_SCOPES, scopeStatus, type ScopeStatus } from '@/lib/scopes'
import { useToken } from '@/lib/use-token'
import '@primer/primitives/dist/css/functional/themes/light.css'
import '@primer/primitives/dist/css/functional/themes/dark.css'
import './style.css'

const PAT_URL = 'https://github.com/settings/tokens/new?scopes=project,read:org,repo&description=Refined+GitHub+Projects'

const CHECKLIST = [
  'Bulk edit, close, and delete items from the project table',
  'Deep duplicate any item with all its fields intact',
  'Search labels, assignees, and issue types inline',
  '⌘A selects all items · Esc clears selection',
]

function ScopeIcon({ status }: { status: ScopeStatus }) {
  if (status === 'granted') return <CheckIcon size={12} className="rgp-setup-scope-icon-granted" />
  if (status === 'missing') return <AlertIcon size={12} className="rgp-setup-scope-icon-missing" />
  return <DotFillIcon size={12} className="rgp-setup-scope-icon-unknown" />
}

function Setup() {
  const { view, info, error, token, showToken, editToken, toggleReveal, validate, disconnect, changeToken } =
    useToken()
  // Neutral dots until validation actually returns — otherwise a fresh page
  // would show three green checks before anything has been verified.
  const grantedScopes = view.kind === 'connected' ? (info?.scopes ?? undefined) : undefined

  return (
    <ThemeProvider colorMode="auto">
      <BaseStyles>
        <div className="rgp-setup">
          <div className="rgp-setup-shell">
            <header className="rgp-setup-hero">
              <h1 className="rgp-setup-hero-title">Refined GitHub Projects</h1>
              <p className="rgp-setup-hero-subtitle">Set up once. Then it just works.</p>
              <p className="rgp-setup-hero-desc">
                Your token stays in your browser. API calls go directly to GitHub — no proxy, no
                tracking.
              </p>
            </header>

            <div className="rgp-setup-top">
              <ul className="rgp-setup-checklist">
                {CHECKLIST.map((item) => (
                  <li key={item} className="rgp-setup-checklist-item">
                    <CheckIcon size={14} className="rgp-setup-checklist-icon" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>

              <div className="rgp-setup-demo">
                <p className="rgp-setup-demo-title">See it work first</p>
                <p className="rgp-setup-demo-body">
                  A four-step run on your own board — select, stack the edit, watch the queue,
                  done. No token needed, nothing written.
                </p>
                <Button block disabled>
                  Run the demo
                </Button>
              </div>
            </div>

            <section className="rgp-setup-token-card">
              <header className="rgp-setup-token-header">
                <h2 className="rgp-setup-token-title">Connect your GitHub token</h2>
                <p className="rgp-setup-token-subtitle">
                  Save once and all features — bulk edits, deep duplicate, field search — share
                  the same token.
                </p>
              </header>

              {view.kind === 'loading' ? null : (
                <div className="rgp-setup-token-body">
                  <div className="rgp-setup-token-left">
                    {view.kind === 'connected' && info ? (
                      <>
                        <Flash variant="success">Connected as @{info.login}</Flash>
                        <div className="rgp-setup-actions-row">
                          <Button onClick={changeToken}>Change token</Button>
                          <Button variant="danger" onClick={() => void disconnect()}>
                            Disconnect
                          </Button>
                        </div>
                      </>
                    ) : (
                      <>
                        {view.kind === 'rejected' && error ? <Flash variant="danger">{error}</Flash> : null}
                        <FormControl>
                          <FormControl.Label>Personal access token</FormControl.Label>
                          <TextInput
                            type={showToken ? 'text' : 'password'}
                            block
                            disabled={view.fieldDisabled}
                            value={token}
                            validationStatus={view.fieldInvalid ? 'error' : undefined}
                            onChange={(e) => editToken(e.target.value)}
                            placeholder="ghp_xxxxxxxxxxxxxxxxxxxx"
                            trailingAction={
                              <TextInput.Action
                                icon={showToken ? EyeClosedIcon : EyeIcon}
                                aria-label={showToken ? 'Hide token' : 'Show token'}
                                onClick={toggleReveal}
                              />
                            }
                          />
                          <FormControl.Caption>
                            Stored in your browser only. Never sent to any server.
                          </FormControl.Caption>
                        </FormControl>
                        <Button variant="primary" disabled={view.primaryDisabled} onClick={() => void validate()}>
                          {view.kind === 'inflight' ? 'Validating…' : 'Validate and save token'}
                        </Button>
                        <p className="rgp-setup-pat-link">
                          Need one?{' '}
                          <a href={PAT_URL} target="_blank" rel="noreferrer">
                            Generate a PAT with the right scopes.
                          </a>
                        </p>
                      </>
                    )}
                  </div>

                  <div className="rgp-setup-scopes-panel">
                    <p className="rgp-setup-scopes-title">Required scopes</p>
                    {REQUIRED_SCOPES.map(({ scope, why }) => (
                      <div key={scope} className="rgp-setup-scope-row">
                        <ScopeIcon status={scopeStatus(grantedScopes, scope)} />
                        <code className="rgp-setup-scope-name">{scope}</code>
                        <span className="rgp-setup-scope-why">{why}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </section>
          </div>
        </div>
      </BaseStyles>
    </ThemeProvider>
  )
}

createRoot(document.getElementById('root')!).render(<Setup />)
