import { AlertIcon, CheckCircleIcon, XIcon } from '@primer/octicons-react'
import { Button } from '@primer/react'
import { useEffect, useReducer, useState } from 'react'
import { cancelQueue, errorLog, queuePhase, retryFailed, useQueueState } from '@/lib/write-queue'

export function QueueToast() {
  const s = useQueueState()
  const [open, setOpen] = useState(false)
  const [, tick] = useReducer((n: number) => n + 1, 0)
  const phase = queuePhase(s)

  // The countdown is the only thing that changes while we sit out a rate limit,
  // so it drives its own repaint rather than the store re-broadcasting.
  useEffect(() => {
    if (s.pausedUntil === null) return
    const id = setInterval(tick, 1000)
    return () => clearInterval(id)
  }, [s.pausedUntil])

  if (phase === 'idle') return null

  const settled = s.done + s.failed
  const pct = Math.round((settled / s.total) * 100)
  const seconds = s.pausedUntil ? Math.max(0, Math.ceil((s.pausedUntil - Date.now()) / 1000)) : 0
  const live = phase === 'running' || phase === 'paused'

  return (
    <div className={`rgp-queue rgp-queue-${phase}`} role="status" aria-live="polite">
      <div className="rgp-queue-head">
        {live ? <span className="rgp-queue-spinner" /> : null}
        {phase === 'partial' ? <AlertIcon size={13} /> : null}
        {phase === 'done' ? <CheckCircleIcon size={13} /> : null}
        <span className="rgp-queue-title">Bulk update · {s.total} items</span>
        <span className="rgp-queue-count">
          {settled}/{s.total}
        </span>
        <button
          type="button"
          className="rgp-queue-x"
          aria-label={live ? 'Cancel' : 'Dismiss'}
          onClick={cancelQueue}
        >
          <XIcon size={12} />
        </button>
      </div>

      <div className="rgp-queue-bar">
        <div className="rgp-rail">
          <i style={{ width: `${pct}%` }} />
        </div>
        <span className="rgp-queue-pct">{pct}%</span>
      </div>

      {phase === 'running' ? (
        <p className="rgp-queue-status">
          <span className="rgp-queue-pulse" />
          Updating item {Math.min(settled + 1, s.total)} of {s.total}…
          {s.current ? ` (${s.current})` : ''}
        </p>
      ) : null}

      {phase === 'paused' ? (
        <p className="rgp-queue-callout">Rate limited — retrying in {seconds}s</p>
      ) : null}

      {phase === 'partial' ? (
        <div className="rgp-queue-status">
          <button
            type="button"
            className="rgp-queue-expand"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
          >
            {s.failed} failed {open ? '▴' : '▾'}
          </button>
          {open ? (
            <>
              <ul className="rgp-queue-failures">
                {s.failures.map((f) => (
                  <li key={`${f.task.itemId}:${f.task.fieldId}`}>
                    <span>{f.task.label}</span>
                    <span className="rgp-queue-error">{f.message}</span>
                  </li>
                ))}
              </ul>
              <div className="rgp-queue-actions">
                <Button size="small" onClick={retryFailed}>
                  Retry Failed
                </Button>
                <Button
                  size="small"
                  variant="invisible"
                  onClick={() => void navigator.clipboard.writeText(errorLog(s.failures))}
                >
                  Copy Error Log
                </Button>
                <Button
                  size="small"
                  variant="invisible"
                  onClick={() =>
                    void navigator.clipboard.writeText(
                      s.failures.map((f) => f.task.label).join('\n'),
                    )
                  }
                >
                  Copy Failed Items
                </Button>
              </div>
            </>
          ) : null}
        </div>
      ) : null}

      {phase === 'done' ? (
        <div className="rgp-queue-status">
          <span>All tasks complete — reload to see your changes.</span>
          <Button size="small" onClick={() => location.reload()}>
            Reload
          </Button>
        </div>
      ) : null}
    </div>
  )
}
