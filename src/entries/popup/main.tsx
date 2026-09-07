import { EyeClosedIcon, EyeIcon } from '@primer/octicons-react'
import { BaseStyles, Button, FormControl, Spinner, TextInput } from '@primer/react'
import { ThemeProvider } from '@primer/react/next'
import { QueryClientProvider } from '@tanstack/react-query'
import { createRoot } from 'react-dom/client'
import { browser } from 'wxt/browser'
import { queryClient } from '@/lib/query-client'
import { PAT_URL } from '@/lib/scopes'
import { useToken } from '@/lib/use-token'
import { AccountRow } from '@/ui/token/account-row'
import { DisconnectConfirm } from '@/ui/token/disconnect-confirm'
import { ScopeChips } from '@/ui/token/scope-chips'
import { StatusCallout } from '@/ui/token/status-callout'
import '@primer/primitives/dist/css/functional/themes/light.css'
import '@primer/primitives/dist/css/functional/themes/dark.css'
import './style.css'

function Popup() {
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
  const version = browser.runtime.getManifest().version

  return (
    <ThemeProvider colorMode="auto">
      <BaseStyles>
        <div className="rgp-popup">
          <div className="rgp-popup-panel">
            <div className="rgp-popup-stack">
              <header className="rgp-popup-header">
                <div className="rgp-popup-title-row">
                  <h1 className="rgp-popup-title">Refined GitHub Projects</h1>
                  <span className="rgp-popup-version">v{version}</span>
                </div>
                <p className="rgp-popup-tagline">Bulk power tools for GitHub Projects.</p>
              </header>

              {view.kind === 'loading' ? null : (
                <>
                  <section className="rgp-popup-card">
                    <StatusCallout kind={view.kind} login={info?.login} error={error} />

                    {view.showField ? (
                      <>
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
                            Stored in your browser only. Never sent to any server.{' '}
                            <a href={PAT_URL} target="_blank" rel="noreferrer">
                              Need one? Generate a PAT with the right scopes.
                            </a>
                          </FormControl.Caption>
                        </FormControl>

                        <div className="rgp-popup-actions">
                          <Button
                            variant="primary"
                            block
                            disabled={view.primaryDisabled}
                            leadingVisual={view.kind === 'inflight' ? <Spinner size="small" /> : undefined}
                            onClick={() => void validate()}
                          >
                            {view.primaryLabel}
                          </Button>
                          <Button block onClick={() => void browser.runtime.openOptionsPage()}>
                            Open full setup
                          </Button>
                        </div>
                      </>
                    ) : view.kind === 'confirm' && info ? (
                      <DisconnectConfirm
                        login={info.login}
                        onKeep={cancelDisconnect}
                        onConfirm={() => void disconnect()}
                      />
                    ) : info ? (
                      <div className="rgp-popup-actions">
                        <AccountRow info={info} />
                        <ScopeChips scopes={info.scopes} />
                        <div className="rgp-popup-grid-2">
                          <Button onClick={changeToken}>Change token</Button>
                          <Button variant="invisible" disabled className="rgp-popup-quiet-accent">
                            ↻ Replay tour
                          </Button>
                        </div>
                        <Button
                          variant="invisible"
                          block
                          className="rgp-popup-tertiary"
                          onClick={() => void browser.runtime.openOptionsPage()}
                        >
                          Open full setup
                        </Button>
                        <div className="rgp-popup-account-footer">
                          <span className="rgp-popup-footer-copy">Stored in this browser only</span>
                          <Button
                            variant="invisible"
                            className="rgp-popup-disconnect-link"
                            onClick={askDisconnect}
                          >
                            Disconnect
                          </Button>
                        </div>
                      </div>
                    ) : null}
                  </section>

                  {view.showDemoCard ? (
                    <section className="rgp-popup-demo">
                      <p className="rgp-popup-demo-title">Not sure what it does?</p>
                      <p className="rgp-popup-demo-body">
                        Watch a bulk update run on your board. Nothing gets written.
                      </p>
                      <Button block disabled>
                        Show me the demo
                      </Button>
                    </section>
                  ) : null}

                  <footer className="rgp-popup-footer">
                    <p className="rgp-popup-footer-copy">Open a GitHub Projects table to start.</p>
                    <div className="rgp-popup-keys">
                      <span className="rgp-popup-key">
                        <kbd className="rgp-popup-kbd">⌘A</kbd>
                        select all
                      </span>
                      <span className="rgp-popup-key">
                        <kbd className="rgp-popup-kbd">Esc</kbd>
                        clear
                      </span>
                    </div>
                  </footer>
                </>
              )}
            </div>
          </div>
        </div>
      </BaseStyles>
    </ThemeProvider>
  )
}

createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={queryClient}>
    <Popup />
  </QueryClientProvider>,
)
