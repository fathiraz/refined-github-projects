import { AlertIcon, CheckCircleIcon, XIcon } from '@primer/octicons-react'
import { Button, IconButton, ProgressBar, Spinner, VisuallyHidden } from '@primer/react'
import { useEffect, useState } from 'react'
import { plural } from '@/lib/command-bar'
import {
  canRetry,
  cancelQueue,
  errorLog,
  type QueuePhase,
  type QueueState,
  queuePhase,
  queueTitle,
  retryFailed,
  useQueueState,
} from '@/lib/write-queue'

// A fresh pause window needs a fresh countdown right on its first paint, not
// up to 1s later once the interval below first fires. Keying this component
// on `pausedUntil` at the call site remounts it per window, so the lazy
// `useState` initializer — allowed to read the clock, unlike render or effect
// bodies — is what seeds `now` correctly instead of a synchronous effect set.
function PausedCountdown({ pausedUntil }: { pausedUntil: number }) {
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(id)
  }, [])

  const seconds = Math.max(0, Math.ceil((pausedUntil - now) / 1000))
  return (
    <p className="rgp-queue-callout">
      GitHub asked us to slow down. Trying again in {plural(seconds, 'second')}.
    </p>
  )
}

/** The card's one live region: a short sentence that moves with the phase, never with an item,
 *  a percent or the countdown. The same element stays mounted while idle, so a screen reader is
 *  already watching it when the first sentence lands. */
const liveRegion = (text: string) => <VisuallyHidden role="status">{text}</VisuallyHidden>

function sentence(s: QueueState, phase: QueuePhase): string {
  switch (phase) {
    case 'running':
      return `${s.verb} ${plural(s.total, 'item')}.`
    case 'paused':
      return 'Paused. Trying again soon.'
    case 'partial':
      return `${s.done} of ${s.total} done, ${s.failed} failed.`
    default:
      return `Done. ${s.done} of ${s.total} updated. Reload to see the changes.`
  }
}

const BAR_COLOUR = {
  running: 'accent.emphasis',
  paused: 'attention.emphasis',
  partial: 'attention.emphasis',
  done: 'success.emphasis',
  idle: 'accent.emphasis',
}

export function QueueToast() {
  const s = useQueueState()
  const [open, setOpen] = useState(false)
  const phase = queuePhase(s)

  if (phase === 'idle') return <div>{liveRegion('')}</div>

  const settled = s.done + s.failed
  const pct = Math.round((settled / s.total) * 100)
  const live = phase === 'running' || phase === 'paused'

  return (
    <div className={`rgp-queue rgp-queue-${phase}`}>
      {liveRegion(sentence(s, phase))}
      <div className="rgp-queue-head">
        {live ? <Spinner className="rgp-queue-busy" size="small" srText={null} /> : null}
        {phase === 'partial' ? <AlertIcon size={13} /> : null}
        {phase === 'done' ? <CheckCircleIcon size={13} /> : null}
        <span className="rgp-queue-title">{queueTitle(s)}</span>
        <span className="rgp-queue-count">
          {settled}/{s.total}
        </span>
        {live ? (
          <Button size="small" onClick={cancelQueue}>
            Stop
          </Button>
        ) : (
          <IconButton
            size="small"
            variant="invisible"
            icon={XIcon}
            aria-label="Close"
            onClick={cancelQueue}
          />
        )}
      </div>

      <div className="rgp-queue-bar">
        <ProgressBar
          className="rgp-queue-meter"
          progress={pct}
          bg={BAR_COLOUR[phase]}
          aria-label={`${s.done} of ${s.total} done${s.failed > 0 ? `, ${s.failed} failed` : ''}`}
        />
        <span className="rgp-queue-pct">{pct}%</span>
      </div>

      {phase === 'running' ? (
        <p className="rgp-queue-status">
          {s.verb} item {Math.min(settled + 1, s.total)} of {s.total}…
          {s.current ? ` (${s.current})` : ''}
        </p>
      ) : null}

      {phase === 'paused' && s.pausedUntil !== null ? (
        <PausedCountdown key={s.pausedUntil} pausedUntil={s.pausedUntil} />
      ) : null}

      {phase === 'partial' ? (
        <div className="rgp-queue-status">
          <button
            type="button"
            className="rgp-queue-expand"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
          >
            {open ? 'Hide' : 'Show'} {plural(s.failed, 'failed item')}
          </button>
          {open ? (
            <>
              <ul className="rgp-queue-failures">
                {s.failures.map((f, i) => (
                  <li key={i}>
                    <span>{f.task.label}</span>
                    <span className="rgp-queue-error">{f.message}</span>
                  </li>
                ))}
              </ul>
              <div className="rgp-queue-actions">
                {canRetry(s) ? (
                  <Button size="small" onClick={retryFailed}>
                    Try again
                  </Button>
                ) : null}
                <Button
                  size="small"
                  variant="invisible"
                  onClick={() => void navigator.clipboard.writeText(errorLog(s.failures))}
                >
                  Copy errors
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
                  Copy failed items
                </Button>
              </div>
            </>
          ) : null}
        </div>
      ) : null}

      {phase === 'done' ? (
        <div className="rgp-queue-status">
          <span>Done. Reload to see the changes.</span>
          <Button size="small" onClick={() => location.reload()}>
            Reload
          </Button>
        </div>
      ) : null}
    </div>
  )
}
