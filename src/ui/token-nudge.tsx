import { Banner, Button } from '@primer/react'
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
    <div className="rgp-bar" role={gate === 'missing' ? 'status' : 'alert'}>
      {gate === 'missing' ? (
        <Banner
          variant="warning"
          className="rgp-bar-nudge"
          title="Add a GitHub token to use Refined GitHub Projects."
          primaryAction={
            <Button size="small" onClick={() => void sendMessage('openOptions', undefined)}>
              Add token
            </Button>
          }
        />
      ) : (
        <Banner
          variant="critical"
          className="rgp-bar-nudge"
          title="Could not verify GitHub access right now."
          description="Reload the page or reopen the extension."
        />
      )}
    </div>
  )
}
