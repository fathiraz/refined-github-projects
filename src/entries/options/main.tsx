import { CheckIcon } from '@primer/octicons-react'
import { BaseStyles, Button, ToggleSwitch } from '@primer/react'
import { ThemeProvider } from '@primer/react/next'
import { QueryClientProvider } from '@tanstack/react-query'
import { useEffect, useId, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { queryClient } from '@/lib/query-client'
import { missingScopes, REQUIRED_SCOPES, scopeStatus } from '@/lib/scopes'
import { singleKeyShortcutsStorage } from '@/lib/storage'
import { useToken } from '@/lib/use-token'
import {
  AccountFooter,
  AccountRow,
  DisconnectConfirm,
  ScopeMark,
  ScopeWarning,
  StatusCallout,
  TokenForm,
} from '@/ui/token'
import '@primer/primitives/dist/css/functional/themes/light.css'
import '@primer/primitives/dist/css/functional/themes/dark.css'
import './style.css'

const CHECKLIST = [
  'Bulk edit, close, and delete items from the project table',
  'Deep duplicate any item with all its fields intact',
  'Search labels, assignees, and issue types inline',
  'Ctrl+A or ⌘A selects all · Esc clears',
]

function Setup() {
  const tk = useToken()
  const { view, info } = tk
  const [singleKey, setSingleKey] = useState(true)
  const shortcutLabelId = useId()

  useEffect(() => {
    void singleKeyShortcutsStorage.getValue().then(setSingleKey)
    return singleKeyShortcutsStorage.watch(setSingleKey)
  }, [])
  // Neutral dots until validation actually returns — otherwise a fresh page
  // would show three green checks before anything has been verified.
  const grantedScopes =
    view.kind === 'connected' || view.kind === 'confirm' ? (info?.scopes ?? undefined) : undefined
  const missing = missingScopes(grantedScopes)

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
            </div>

            <section className="rgp-setup-token-card">
              <header className="rgp-setup-token-header">
                <h2 className="rgp-setup-token-title">Connect your GitHub token</h2>
                <StatusCallout
                  kind={view.kind}
                  login={info?.login}
                  error={tk.error}
                  headingLevel="h3"
                />
              </header>

              {view.kind === 'loading' ? null : (
                <div className="rgp-setup-token-body">
                  <div className="rgp-setup-token-left">
                    {view.kind === 'confirm' && info ? (
                      <DisconnectConfirm
                        login={info.login}
                        onKeep={tk.cancelDisconnect}
                        onConfirm={() => void tk.disconnect()}
                      />
                    ) : view.kind === 'connected' && info ? (
                      <>
                        <AccountRow info={info} />
                        <div className="rgp-setup-actions-row">
                          <Button variant="primary" onClick={tk.changeToken}>
                            Change token
                          </Button>
                        </div>
                        <AccountFooter onDisconnect={tk.askDisconnect} />
                      </>
                    ) : (
                      <TokenForm {...tk} />
                    )}
                  </div>

                  <div className="rgp-setup-scopes-panel">
                    <p className="rgp-setup-scopes-title">Permissions the token needs</p>
                    {REQUIRED_SCOPES.map(({ scope, why }) => {
                      const status = scopeStatus(grantedScopes, scope)
                      return (
                        <div key={scope} className="rgp-setup-scope-row">
                          <ScopeMark status={status} className={`rgp-setup-scope-icon-${status}`} />
                          <code className="rgp-setup-scope-name">{scope}</code>
                          <span className="rgp-setup-scope-why">{why}</span>
                        </div>
                      )
                    })}
                    {missing.length > 0 ? <ScopeWarning missing={missing} /> : null}
                  </div>
                </div>
              )}
            </section>

            <section className="rgp-setup-prefs">
              <div className="rgp-setup-pref-text">
                <span id={shortcutLabelId} className="rgp-setup-pref-title">
                  Single-key shortcuts
                </span>
                <span className="rgp-setup-pref-desc">
                  Use single-letter shortcuts like e, m, and a when items are selected.
                </span>
              </div>
              <ToggleSwitch
                aria-labelledby={shortcutLabelId}
                checked={singleKey}
                onChange={(next) => {
                  setSingleKey(next)
                  void singleKeyShortcutsStorage.setValue(next)
                }}
              />
            </section>
          </div>
        </div>
      </BaseStyles>
    </ThemeProvider>
  )
}

createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={queryClient}>
    <Setup />
  </QueryClientProvider>,
)
