import { Button, Flash } from '@primer/react'
import { useQuery } from '@tanstack/react-query'
import { sendMessage } from '@/lib/messages'
import { tokenStatusQuery } from '@/lib/use-token'

export type TokenGate = 'ok' | 'missing' | 'unreadable'

/** `missing` once the background says there is no token; `unreadable` after three failed first
 *  reads, 800 ms apart (a later refetch that fails keeps the last known state). Still loading
 *  counts as `ok`, so the nudge never flashes. A stale read refetches on focus, so saving a token
 *  on the setup tab clears the nudge when the user comes back. */
export function useTokenGate(): TokenGate {
  const status = useQuery({ ...tokenStatusQuery, retry: 2, retryDelay: 800, staleTime: 0 })
  if (status.isError && status.data === undefined) return 'unreadable'
  return status.data === null ? 'missing' : 'ok'
}

export function TokenNudge({ gate }: { gate: 'missing' | 'unreadable' }) {
  return (
    <div className="rgp-bar">
      {gate === 'missing' ? (
        <Flash variant="warning" role="status" className="rgp-bar-nudge">
          <span>Add a GitHub token to use Refined GitHub Projects.</span>
          <Button size="small" onClick={() => void sendMessage('openOptions', undefined)}>
            Set up GitHub token
          </Button>
        </Flash>
      ) : (
        <Flash variant="danger" role="alert" className="rgp-bar-nudge">
          Could not verify GitHub access right now. Reload the page or reopen the extension.
        </Flash>
      )}
    </div>
  )
}
