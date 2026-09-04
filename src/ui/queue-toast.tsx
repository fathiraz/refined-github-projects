import { useQueueState } from '@/lib/write-queue'

export function QueueToast() {
  const { total, done, failed, running } = useQueueState()
  if (total === 0) return null

  const settled = done + failed
  return (
    <div className="rgp-toast" role="status" aria-live="polite">
      <div>
        {running ? 'Bulk update' : 'Run finished'} · {settled}/{total} writes
        {failed > 0 ? ` · ${failed} failed` : ''}
      </div>
      <div className="rgp-rail">
        <i style={{ width: `${Math.round((settled / total) * 100)}%` }} />
      </div>
    </div>
  )
}
