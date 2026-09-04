import { EyeClosedIcon, EyeIcon } from '@primer/octicons-react'
import { BaseStyles, Button, Flash, FormControl, Spinner, TextInput } from '@primer/react'
import { ThemeProvider } from '@primer/react/next'
import { createRoot } from 'react-dom/client'
import { browser } from 'wxt/browser'
import { useToken } from '@/lib/use-token'
import '@primer/primitives/dist/css/functional/themes/light.css'
import '@primer/primitives/dist/css/functional/themes/dark.css'
import './style.css'

const PAT_URL = 'https://github.com/settings/tokens/new?scopes=project,read:org,repo&description=Refined+GitHub+Projects'

function Popup() {
  const { view, info, error, token, showToken, editToken, toggleReveal, validate, disconnect, changeToken } =
    useToken()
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
                    {view.kind === 'connected' && info ? (
                      <Flash variant="success">Connected as @{info.login}</Flash>
                    ) : null}
                    {view.kind === 'rejected' && error ? <Flash variant="danger">{error}</Flash> : null}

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
                    ) : (
                      <div className="rgp-popup-actions">
                        <div className="rgp-popup-actions-row">
                          <Button onClick={changeToken}>Change token</Button>
                          <Button variant="danger" onClick={() => void disconnect()}>
                            Disconnect
                          </Button>
                        </div>
                        <Button block onClick={() => void browser.runtime.openOptionsPage()}>
                          Open full setup
                        </Button>
                        {view.showReplayTour ? (
                          <Button block disabled>
                            ↻ Replay the tour
                          </Button>
                        ) : null}
                      </div>
                    )}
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

createRoot(document.getElementById('root')!).render(<Popup />)
