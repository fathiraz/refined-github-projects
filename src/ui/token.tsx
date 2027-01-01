import {
  AlertIcon,
  CheckIcon,
  DashIcon,
  EyeClosedIcon,
  EyeIcon,
  XIcon,
} from '@primer/octicons-react'
import {
  Banner,
  Button,
  FormControl,
  Label,
  Spinner,
  TextInput,
  VisuallyHidden,
} from '@primer/react'
import type { ReactNode } from 'react'
import type { TokenInfo } from '@/lib/messages'
import { type PopupKind, statusCallout } from '@/lib/popup-state'
import {
  missingScopes,
  PAT_URL,
  REQUIRED_SCOPES,
  type ScopeStatus,
  scopeStatus,
} from '@/lib/scopes'
import type { UseToken } from '@/lib/use-token'
import './token.css'

const UNITS: readonly [string, number][] = [
  ['d', 86_400_000],
  ['h', 3_600_000],
  ['m', 60_000],
]

/** Anything inside the last minute reads as "just now" — a token checked 12
 *  seconds ago and one checked 48 seconds ago are the same fact to a reader.
 *  Hand-rolled to match the design copy ("checked 2m ago") exactly — the
 *  `Intl.RelativeTimeFormat` equivalent renders "2 min. ago", and Primer's
 *  `RelativeTime` renders "2 minutes ago" through a custom element. */
export function relativeTime(then: number, now: number = Date.now()): string {
  const elapsed = now - then
  // Negated rather than `elapsed < 60_000` so a NaN elapsed — a token record
  // stored by an older build, before `checkedAt` existed — takes this branch
  // instead of falling through to a `find` that matches nothing.
  if (!(elapsed >= 60_000)) return 'just now'
  // Past the 60s cutoff the 'm' entry always matches, so the loop always
  // returns — no fallback needed after it.
  const [unit, ms] = UNITS.find(([, ms]) => elapsed >= ms)!
  return `${Math.floor(elapsed / ms)}${unit} ago`
}

const VARIANT = {
  accent: 'info',
  attention: 'warning',
  danger: 'critical',
  success: 'success',
} as const

/** One status per surface: a compact Banner in a plain `role="status"` wrapper, so a change of
 *  state is announced. */
export function StatusCallout(props: {
  kind: PopupKind
  login?: string | null
  error?: string | null
  /** The title's heading level: `h2` unless the page already has an `h2` this sits under. */
  headingLevel?: 'h2' | 'h3'
}) {
  const view = statusCallout(props.kind, { login: props.login, error: props.error })
  if (!view) return null
  return (
    <div role="status">
      <Banner variant={VARIANT[view.tone]} layout="compact">
        <Banner.Title as={props.headingLevel ?? 'h2'}>{view.text}</Banner.Title>
      </Banner>
    </div>
  )
}

const SCOPE_STATE = {
  granted: { Icon: CheckIcon, word: 'Granted', variant: 'success' },
  missing: { Icon: XIcon, word: 'Missing', variant: 'danger' },
  unknown: { Icon: DashIcon, word: 'Not checked yet', variant: 'secondary' },
} as const

/** A scope's state without colour: an icon you can see and the word a screen reader hears. */
export function ScopeMark({ status, className }: { status: ScopeStatus; className?: string }) {
  const { Icon, word } = SCOPE_STATE[status]
  return (
    <>
      <Icon size={12} className={className} />
      <VisuallyHidden>{word}: </VisuallyHidden>
    </>
  )
}

/** Names the permissions a classic token lacks, and where to create one that has them. */
export function ScopeWarning({ missing }: { missing: string[] }) {
  return (
    <p className="rgp-scope-chips-warning">
      Some features won't work without <code>{missing.join(', ')}</code>.{' '}
      <a href={PAT_URL} target="_blank" rel="noreferrer">
        Create a token with these permissions
      </a>
    </p>
  )
}

export function ScopeChips({ scopes }: { scopes: string[] | null }) {
  const missing = missingScopes(scopes)
  return (
    <div className="rgp-scope-chips">
      <div className="rgp-scope-chips-row">
        {REQUIRED_SCOPES.map(({ scope }) => {
          const status = scopeStatus(scopes, scope)
          return (
            <Label key={scope} variant={SCOPE_STATE[status].variant}>
              <ScopeMark status={status} /> {scope}
            </Label>
          )
        })}
      </div>
      {missing.length > 0 ? <ScopeWarning missing={missing} /> : null}
    </div>
  )
}

export function AccountRow({ info }: { info: TokenInfo }) {
  // A token saved by v1.5.0 has no stored account (`login: ''`), so the kind is unknown too.
  const kind = !info.login
    ? 'Account not checked yet'
    : info.scopes === null
      ? 'Fine-grained token'
      : 'Classic token'
  return (
    <div className="rgp-acct">
      <span className="rgp-acct-avatar">{info.login ? info.login[0].toUpperCase() : '?'}</span>
      <span className="rgp-acct-text">
        <span className="rgp-acct-name">{info.login ? `@${info.login}` : 'Token saved'}</span>
        <span className="rgp-acct-meta">
          {kind}
          {/* A stored token with no metadata reports `checkedAt: 0`, not a real check time. */}
          {Number.isFinite(info.checkedAt) && info.checkedAt > 0
            ? ` · checked ${relativeTime(info.checkedAt)}`
            : null}
        </span>
      </span>
      <Label variant="success">Active</Label>
    </div>
  )
}

/** The connected card's last row, the same on the popup and the setup page. */
export function AccountFooter({ onDisconnect }: { onDisconnect: () => void }) {
  return (
    <div className="rgp-acct-footer">
      <span>Stored in this browser only</span>
      <Button variant="invisible" className="rgp-disconnect-link" onClick={onDisconnect}>
        Disconnect
      </Button>
    </div>
  )
}

export function DisconnectConfirm({
  login,
  onKeep,
  onConfirm,
}: {
  login: string
  onKeep: () => void
  onConfirm: () => void
}) {
  return (
    <div className="rgp-confirm">
      <AlertIcon size={16} className="rgp-confirm-icon" />
      <p className="rgp-confirm-title">
        {login ? `Disconnect @${login}?` : 'Disconnect this token?'}
      </p>
      <p className="rgp-confirm-body">
        Bulk edit, deep duplicate, and field search stop working in every open tab. Your boards,
        items, and history are untouched.
      </p>
      <div className="rgp-confirm-actions">
        <Button block onClick={onKeep}>
          Stay connected
        </Button>
        <Button block variant="danger" onClick={onConfirm}>
          Disconnect
        </Button>
      </div>
      <p className="rgp-confirm-footnote">
        Nothing is revoked on GitHub — paste the same token back any time, or revoke it there.
      </p>
    </div>
  )
}

/** The token field and its one button, the same on the popup and the setup page. A page adds only
 *  what is its own (the popup's "Open full setup") as `children`, after the button. */
export function TokenForm(
  props: Pick<
    UseToken,
    'view' | 'token' | 'showToken' | 'editToken' | 'toggleReveal' | 'validate'
  > & {
    children?: ReactNode
  },
) {
  const { view, showToken } = props
  return (
    <>
      <FormControl>
        <FormControl.Label>Personal access token</FormControl.Label>
        <TextInput
          type={showToken ? 'text' : 'password'}
          spellCheck={false}
          autoComplete="off"
          block
          disabled={view.fieldDisabled}
          value={props.token}
          validationStatus={view.fieldInvalid ? 'error' : undefined}
          onChange={(e) => props.editToken(e.target.value)}
          placeholder="ghp_xxxxxxxxxxxxxxxxxxxx"
          trailingAction={
            <TextInput.Action
              icon={showToken ? EyeClosedIcon : EyeIcon}
              aria-label={showToken ? 'Hide token' : 'Show token'}
              onClick={props.toggleReveal}
            />
          }
        />
        <FormControl.Caption>
          Stored in your browser only. Sent only to api.github.com.{' '}
          <a href={PAT_URL} target="_blank" rel="noreferrer">
            Create a token on GitHub
          </a>
        </FormControl.Caption>
      </FormControl>
      <div className="rgp-token-actions">
        <Button
          variant="primary"
          block
          disabled={view.primaryDisabled}
          leadingVisual={view.kind === 'inflight' ? <Spinner size="small" /> : undefined}
          onClick={() => void props.validate()}
        >
          {view.primaryLabel}
        </Button>
        {props.children}
      </div>
    </>
  )
}
