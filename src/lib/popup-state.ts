import type { TokenInfo } from '@/lib/messages'

export type PopupKind = 'loading' | 'cold' | 'inflight' | 'connected' | 'confirm' | 'rejected'

export interface PopupInput {
  ready: boolean
  info: TokenInfo | null
  editing: boolean
  busy: boolean
  error: string | null
  confirming: boolean
  token?: string
}

export interface PopupView {
  kind: PopupKind
  showField: boolean
  fieldDisabled: boolean
  fieldInvalid: boolean
  /** The design keeps this after a rejection on purpose — a user who just failed
   *  to authenticate is exactly who needs to see it's worth retrying. */
  showDemoCard: boolean
  showReplayTour: boolean
  primaryLabel: string
  primaryDisabled: boolean
}

function kindOf({ ready, info, editing, busy, error, confirming }: PopupInput): PopupKind {
  if (!ready) return 'loading'
  if (busy) return 'inflight'
  if (error) return 'rejected'
  if (info && confirming) return 'confirm'
  if (info && !editing) return 'connected'
  return 'cold'
}

export function popupView(input: PopupInput): PopupView {
  const kind = kindOf(input)
  const hasToken = (input.token ?? '').length > 0
  return {
    kind,
    showField: kind === 'cold' || kind === 'inflight' || kind === 'rejected',
    fieldDisabled: kind === 'inflight',
    fieldInvalid: kind === 'rejected',
    showDemoCard: kind === 'cold' || kind === 'inflight' || kind === 'rejected',
    showReplayTour: kind === 'connected',
    primaryLabel: kind === 'inflight' ? 'Validating…' : 'Validate and save',
    primaryDisabled: kind === 'inflight' || !hasToken,
  }
}

export type StatusTone = 'accent' | 'attention' | 'danger' | 'success'

export interface StatusCalloutView {
  tone: StatusTone
  text: string
}

/** One shell, five states — every popup and setup state announces itself in the
 *  same box. A token mid disconnect-confirm is still connected (nothing has
 *  been revoked yet), so `confirm` warns rather than alarms. */
export function statusCallout(
  kind: PopupKind,
  ctx: { login?: string | null; error?: string | null } = {},
): StatusCalloutView | null {
  switch (kind) {
    case 'loading':
      return null
    case 'cold':
      return { tone: 'accent', text: 'Not connected yet — paste a token to start.' }
    case 'inflight':
      return { tone: 'accent', text: 'Checking this token with GitHub…' }
    case 'connected':
      return { tone: 'success', text: ctx.login ? `Connected as @${ctx.login}` : 'Connected' }
    case 'confirm':
      return { tone: 'attention', text: 'Confirm below to disconnect this token.' }
    case 'rejected':
      return { tone: 'danger', text: ctx.error ?? 'GitHub rejected this token.' }
  }
}
