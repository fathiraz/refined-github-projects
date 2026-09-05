import { AlertIcon, CheckIcon, DotFillIcon, EyeClosedIcon, EyeIcon } from '@primer/octicons-react'
import { BaseStyles, Button, Flash, FormControl, TextInput } from '@primer/react'
import { ThemeProvider } from '@primer/react/next'
import { createRoot } from 'react-dom/client'
import type { PopupKind } from '@/lib/popup-state'
import { PAT_URL, REQUIRED_SCOPES, scopeStatus, type ScopeStatus } from '@/lib/scopes'
import { useToken } from '@/lib/use-token'
import { AccountRow } from '@/ui/token/account-row'
import { DisconnectConfirm } from '@/ui/token/disconnect-confirm'
import { ScopeChips } from '@/ui/token/scope-chips'
import '@primer/primitives/dist/css/functional/themes/light.css'
import '@primer/primitives/dist/css/functional/themes/dark.css'
import './style.css'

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

// A token that's mid disconnect-confirm is still connected — nothing has
// actually been revoked yet — so `confirm` reads the same as `connected`.
function TokenStatusLine({ kind }: { kind: PopupKind }) {
  if (kind === 'connected' || kind === 'confirm')
    return (
      <span className="rgp-setup-token-status rgp-setup-token-status-connected">
        <CheckIcon size={12} /> Connected
      </span>
    )
  if (kind === 'inflight')
    return (
      <span className="rgp-setup-token-status rgp-setup-token-status-inflight">
        <DotFillIcon size={12} /> Validating…
      </span>
    )
  if (kind === 'rejected')
    return (
      <span className="rgp-setup-token-status rgp-setup-token-status-rejected">
        <AlertIcon size={12} /> GitHub rejected this token
      </span>
    )
  return (
    <span className="rgp-setup-token-status rgp-setup-token-status-cold">
      <DotFillIcon size={12} /> Not connected yet
    </span>
  )
}

function Setup() {
  const {
    view,
    info,
    error,
    token,
    showToken,
    editToken,
    toggleReveal,
    validate,
    disconnect,
    changeToken,
    askDisconnect,
    cancelDisconnect,
  } = useToken()
  // Neutral dots until validation actually returns — otherwise a fresh page
  // would show three green checks before anything has been verified.
  const grantedScopes =
    view.kind === 'connected' || view.kind === 'confirm' ? (info?.scopes ?? undefined) : undefined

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
                {view.kind === 'loading' ? null : <TokenStatusLine kind={view.kind} />}
              </header>

              {view.kind === 'loading' ? null : (
                <div className="rgp-setup-token-body">
                  <div className="rgp-setup-token-left">
                    {view.kind === 'confirm' && info ? (
                      <DisconnectConfirm
                        login={info.login}
                        onKeep={cancelDisconnect}
                        onConfirm={() => void disconnect()}
                      />
                    ) : view.kind === 'connected' && info ? (
                      <>
                        <AccountRow info={info} />
                        <ScopeChips scopes={info.scopes} />
                        <div className="rgp-setup-actions-row">
                          <Button variant="primary" onClick={changeToken}>
                            Change token
                          </Button>
                        </div>
                        <div className="rgp-setup-token-footer">
                          <span className="rgp-setup-token-footer-copy">Stored in this browser only</span>
                          <Button variant="invisible" className="rgp-setup-disconnect-link" onClick={askDisconnect}>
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
