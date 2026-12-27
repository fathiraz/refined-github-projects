import { AlertIcon, CheckCircleIcon, DotFillIcon } from '@primer/octicons-react'
import { type PopupKind, statusCallout } from '@/lib/popup-state'
import './style.css'

const ICON = {
  accent: DotFillIcon,
  attention: AlertIcon,
  danger: AlertIcon,
  success: CheckCircleIcon,
}

interface StatusCalloutProps {
  kind: PopupKind
  login?: string | null
  error?: string | null
}

export function StatusCallout({ kind, login, error }: StatusCalloutProps) {
  const view = statusCallout(kind, { login, error })
  if (!view) return null
  const Icon = ICON[view.tone]
  return (
    <div className={`rgp-status rgp-status-${view.tone}`} role="status">
      <Icon size={12} />
      <span>{view.text}</span>
    </div>
  )
}
