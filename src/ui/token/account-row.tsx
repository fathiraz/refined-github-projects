import type { TokenInfo } from '@/lib/messages'
import { relativeTime } from '@/lib/relative-time'
import './style.css'

export function AccountRow({ info }: { info: TokenInfo }) {
  const kind = info.scopes === null ? 'Fine-grained token' : 'Classic token'
  return (
    <div className="rgp-acct">
      <span className="rgp-acct-avatar">{info.login[0]?.toUpperCase()}</span>
      <span className="rgp-acct-text">
        <span className="rgp-acct-name">@{info.login}</span>
        <span className="rgp-acct-meta">
          {kind} · checked {relativeTime(info.checkedAt)}
        </span>
      </span>
      <span className="rgp-acct-badge">Active</span>
    </div>
  )
}
