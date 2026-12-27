import { missingScopes, PAT_URL, REQUIRED_SCOPES, scopeStatus } from '@/lib/scopes'

export function ScopeChips({ scopes }: { scopes: string[] | null }) {
  const missing = missingScopes(scopes)
  return (
    <div className="rgp-scope-chips">
      <div className="rgp-scope-chips-row">
        {REQUIRED_SCOPES.map(({ scope }) => (
          <span key={scope} className={`rgp-scope-chip rgp-scope-chip-${scopeStatus(scopes, scope)}`}>
            {scope}
          </span>
        ))}
      </div>
      {missing.length > 0 ? (
        <p className="rgp-scope-chips-warning">
          Org-owned boards won't load without <code>{missing.join(', ')}</code>.{' '}
          <a href={PAT_URL} target="_blank" rel="noreferrer">
            Fix the scopes
          </a>
        </p>
      ) : null}
    </div>
  )
}
