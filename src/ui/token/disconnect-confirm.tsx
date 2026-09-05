import { AlertIcon } from '@primer/octicons-react'
import { Button } from '@primer/react'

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
      <p className="rgp-confirm-title">Disconnect @{login}?</p>
      <p className="rgp-confirm-body">
        Bulk edit, deep duplicate, and field search stop working in every open tab. Your boards,
        items, and history are untouched.
      </p>
      <div className="rgp-confirm-actions">
        <Button block onClick={onKeep}>
          Keep it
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
