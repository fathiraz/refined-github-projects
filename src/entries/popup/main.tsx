import { BaseStyles, Button } from '@primer/react'
import { ThemeProvider } from '@primer/react/next'
import { QueryClientProvider } from '@tanstack/react-query'
import { createRoot } from 'react-dom/client'
import { browser } from 'wxt/browser'
import { queryClient } from '@/lib/query-client'
import { useToken } from '@/lib/use-token'
import {
  AccountFooter,
  AccountRow,
  DisconnectConfirm,
  ScopeChips,
  StatusCallout,
  TokenForm,
} from '@/ui/token'
import '@primer/primitives/dist/css/functional/themes/light.css'
import '@primer/primitives/dist/css/functional/themes/dark.css'
import './style.css'

function Popup() {
  const tk = useToken()
  const { view, info } = tk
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
                <p className="rgp-popup-tagline">Change many project items at once.</p>
              </header>

              {view.kind === 'loading' ? null : (
                <>
                  <section className="rgp-popup-card">
                    <StatusCallout kind={view.kind} login={info?.login} error={tk.error} />

                    {view.showField ? (
                      <TokenForm {...tk}>
                        <Button block onClick={() => void browser.runtime.openOptionsPage()}>
                          Open full setup
                        </Button>
                      </TokenForm>
                    ) : view.kind === 'confirm' && info ? (
                      <DisconnectConfirm
                        login={info.login}
                        onKeep={tk.cancelDisconnect}
                        onConfirm={() => void tk.disconnect()}
                      />
                    ) : info ? (
                      <div className="rgp-token-actions">
                        <AccountRow info={info} />
                        <ScopeChips scopes={info.scopes} />
                        <Button block onClick={tk.changeToken}>
                          Change token
                        </Button>
                        <Button
                          variant="invisible"
                          block
                          className="rgp-popup-tertiary"
                          onClick={() => void browser.runtime.openOptionsPage()}
                        >
                          Open full setup
                        </Button>
                        <AccountFooter onDisconnect={tk.askDisconnect} />
                      </div>
                    ) : null}
                  </section>

                  <footer className="rgp-popup-footer">
                    <p className="rgp-popup-footer-copy">Open a GitHub Projects table to start.</p>
                    <div className="rgp-popup-keys">
                      <span className="rgp-popup-key">
                        <kbd className="rgp-popup-kbd">Ctrl+A</kbd> or{' '}
                        <kbd className="rgp-popup-kbd">⌘A</kbd> selects all ·{' '}
                        <kbd className="rgp-popup-kbd">Esc</kbd> clears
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
