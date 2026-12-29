import { IterationsIcon } from '@primer/octicons-react'
import { AnchoredOverlay, Button, FormControl, ProgressBar, Select, Spinner } from '@primer/react'
import { useQuery } from '@tanstack/react-query'
import {
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { LOADING_NOTE, isTyped, plural } from '@/lib/command-bar'
import { fetchSprintData } from '@/lib/github'
import { palette, sprintOverlay, usePaletteStep, useSprintOpen } from '@/lib/palette-store'
import { contextFromUrl } from '@/lib/project-table-dom'
import { sweepSlots, syncSlot } from '@/lib/slots'
import {
  SPRINT_RUN,
  activeIteration,
  daysLeft,
  fmt,
  fmtRange,
  futureIterations,
  iterationEndDate,
  nearestUpcoming,
  pickSettings,
  planEndSprint,
  sprintProgress,
  todayUtc,
  v1SettingsKey,
} from '@/lib/sprint-plan'
import { type SprintSettings, sprintSettingsStorage, v1SprintSettingsStorage } from '@/lib/storage'
import { useProjectFields } from '@/lib/use-project-fields'
import { useQueueState } from '@/lib/write-queue'
import { BusyNote, type PaletteProps, StepBanner, StepFoot, runStep } from '@/ui/palette'
import { SettingsForm, settingsKey } from '@/ui/sprint-settings'

type View = 'main' | 'settings' | 'end'

/** Titles shown in End Sprint's preview before "N more". */
const PREVIEW_COUNT = 5

/** Sprint: settings, progress and End Sprint in one step. The views are local state: Escape inside
 *  the step and each view's Cancel go back one view. The palette's back arrow and Escape from the
 *  bar's input leave the step. Keyed by the project: a project change
 *  drops whatever view was open, End Sprint's preview included, and starts again at the progress. */
export function SprintBody(props: PaletteProps): ReactNode {
  return <Sprint key={props.projectId} {...props} />
}

function Sprint(props: PaletteProps & { focusRef?: RefObject<HTMLDivElement | null> }): ReactNode {
  const { projectId, fields } = props
  const [view, setView] = useState<View>('main')
  const ownRef = useRef<HTMLDivElement | null>(null)
  const sprintRef = props.focusRef ?? ownRef
  const prevView = useRef<View>('main')

  useEffect(() => {
    if (prevView.current !== 'main' && view === 'main') {
      sprintRef.current?.focus()
    }
    prevView.current = view
  }, [view, sprintRef])

  const settings = useQuery({
    queryKey: settingsKey(projectId),
    enabled: projectId !== undefined,
    // Read again every time the step opens: another tab may have saved since.
    gcTime: 0,
    staleTime: 0,
    queryFn: async (): Promise<SprintSettings | null> => {
      const ctx = contextFromUrl(location.href)
      return pickSettings({
        projectId: projectId!,
        current: await sprintSettingsStorage.getValue(),
        legacy: await v1SprintSettingsStorage.getValue(),
        legacyKey: ctx ? v1SettingsKey(ctx) : '',
        iterationFieldIds: new Set(
          fields.filter((f) => f.dataType === 'ITERATION').map((f) => f.id),
        ),
      })
    },
  })

  const back = () => props.goTo({ kind: 'root' })
  const current = settings.data

  function content(): ReactNode {
    if (projectId === undefined) {
      return <p className="rgp-step-note">{LOADING_NOTE}</p>
    }
    if (settings.isPending) {
      return (
        <p className="rgp-step-note">
          <Spinner size="small" /> Loading…
        </p>
      )
    }
    if (view === 'settings') {
      return (
        <SettingsForm
          projectId={projectId}
          fields={fields}
          current={current ?? null}
          onDone={() => setView('main')}
        />
      )
    }
    if (!current) {
      return (
        <>
          <p className="rgp-step-note">Sprint tracking isn&apos;t set up for this project yet.</p>
          <div className="rgp-palette-foot">
            <Button size="small" variant="primary" onClick={() => setView('settings')}>
              Set up sprint
            </Button>
          </div>
        </>
      )
    }
    if (view === 'end') {
      return (
        <EndView
          props={props}
          projectId={projectId}
          settings={current}
          onBack={() => setView('main')}
        />
      )
    }
    return (
      <ProgressView
        projectId={projectId}
        settings={current}
        onSettings={() => setView('settings')}
        onEnd={() => setView('end')}
      />
    )
  }

  return (
    <div
      ref={sprintRef}
      tabIndex={-1}
      className="rgp-sprint"
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return
        e.preventDefault()
        e.stopPropagation()
        if (view === 'main') back()
        else setView('main')
      }}
    >
      {content()}
    </div>
  )
}

// --- progress ---------------------------------------------------------------------------------

function Metric(props: { label: string; done: number; total: number }): ReactNode {
  const pct = props.total === 0 ? 0 : Math.min(100, Math.round((props.done / props.total) * 100))
  return (
    <div className="rgp-sprint-metric">
      <div className="rgp-sprint-metric-head">
        <span className="rgp-sprint-metric-label">{props.label}</span>
        <span className="rgp-sprint-metric-count">
          {props.done} of {props.total} ({pct}%)
        </span>
      </div>
      <ProgressBar progress={pct} aria-label={`${props.label}: ${pct}% done`} />
    </div>
  )
}

function ProgressView(props: {
  projectId: string
  settings: SprintSettings
  onSettings: () => void
  onEnd: () => void
}): ReactNode {
  const { projectId, settings } = props
  const [today] = useState(() => todayUtc(new Date()))
  const live = useQueueState().running
  const read = useQuery({
    queryKey: ['sprintItems', projectId, settings.sprintFieldId],
    queryFn: () => fetchSprintData(projectId, settings.sprintFieldId),
    // A read each time the view opens (`gcTime: 0` drops it on leaving), none on refocus.
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  })

  const data = read.data
  const active = data ? activeIteration(data.iterations, data.completedIterations, today) : null
  const upcoming = data ? nearestUpcoming(data.iterations, today) : null

  function body(): ReactNode {
    if (read.isPending) {
      return (
        <p className="rgp-step-note">
          <Spinner size="small" /> Reading the sprint&apos;s items…
        </p>
      )
    }
    if (!data) {
      return (
        <StepBanner
          variant="warning"
          title="Could not load sprint progress."
          description={read.error instanceof Error ? read.error.message : undefined}
          alert
        />
      )
    }
    if (!active) {
      return (
        <>
          <p className="rgp-sprint-name">{settings.sprintFieldName}</p>
          <p className="rgp-step-note">No active sprint</p>
          {upcoming ? (
            <p className="rgp-step-note">
              Next: {upcoming.title} — starts {fmt(upcoming.startDate)}
            </p>
          ) : null}
        </>
      )
    }
    const end = iterationEndDate(active)
    const remaining = daysLeft(end, today)
    const progress = sprintProgress(data.items, settings, active.id)
    return (
      <>
        <div className="rgp-sprint-head">
          <div>
            <p className="rgp-sprint-name">{active.title}</p>
            <p className="rgp-step-note">{fmtRange(active.startDate, end)}</p>
          </div>
          <span
            className="rgp-sprint-days"
            data-tone={remaining <= 1 ? 'danger' : remaining <= 3 ? 'attention' : 'neutral'}
          >
            {plural(remaining, 'day')} left
          </span>
        </div>
        <Metric label="Issues" done={progress.doneIssues} total={progress.totalIssues} />
        {progress.hasPointsField ? (
          <Metric
            label={progress.pointsFieldName || 'Points'}
            done={progress.donePoints}
            total={progress.totalPoints}
          />
        ) : null}
      </>
    )
  }

  return (
    <>
      {body()}
      {live && active ? (
        <p className="rgp-step-note">
          Another change is still running. Wait for it to finish before ending the sprint.
        </p>
      ) : null}
      <div className="rgp-palette-foot">
        <Button size="small" onClick={props.onSettings}>
          Settings
        </Button>
        {active ? (
          <Button size="small" variant="danger" disabled={live} onClick={props.onEnd}>
            End sprint
          </Button>
        ) : null}
      </div>
    </>
  )
}

// --- End Sprint -------------------------------------------------------------------------------

/** The confirm view. It reads the items when it opens and freezes what it read, with the settings
 *  and the clock it judged them by: what it lists and what Confirm sends are that snapshot, so a
 *  settings change in another tab cannot redirect it. */
function EndView(props: {
  props: PaletteProps
  projectId: string
  settings: SprintSettings
  onBack: () => void
}): ReactNode {
  const bar = props.props
  const { projectId } = props
  const [snapshot] = useState(() => ({ settings: props.settings, now: new Date() }))
  const [targetId, setTargetId] = useState<string>()
  const live = useQueueState().running
  const read = useQuery({
    queryKey: ['sprintItems', projectId, snapshot.settings.sprintFieldId, 'end'],
    queryFn: () => fetchSprintData(projectId, snapshot.settings.sprintFieldId),
    // A refetch under the preview would change what Confirm sends.
    staleTime: Infinity,
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  })

  const data = read.data
  const result = useMemo(
    () =>
      data
        ? planEndSprint({
            projectId,
            items: data.items,
            iterations: data.iterations,
            completedIterations: data.completedIterations,
            settings: snapshot.settings,
            now: snapshot.now,
            targetId,
          })
        : null,
    [data, projectId, snapshot, targetId],
  )

  const writes = result && 'writes' in result ? result.writes : []
  const canConfirm = !live && writes.length > 0

  function confirm() {
    if (!canConfirm) return
    runStep(bar, writes, SPRINT_RUN)
  }

  function body(): ReactNode {
    if (read.isPending) {
      return (
        <p className="rgp-step-note">
          <Spinner size="small" /> Reading the sprint&apos;s items…
        </p>
      )
    }
    if (!data || !result) {
      return (
        <StepBanner
          variant="critical"
          title={read.error instanceof Error ? read.error.message : 'Could not read the sprint.'}
          alert
        />
      )
    }
    if ('error' in result) {
      return result.error === 'no-active-sprint' ? (
        <StepBanner variant="warning" title="No active sprint." />
      ) : (
        <StepBanner
          variant="warning"
          title="No upcoming sprint — create one in GitHub's iteration settings first."
        />
      )
    }
    const { active, next } = result
    const later = futureIterations(data.iterations, iterationEndDate(active))
    const shown = writes.slice(0, PREVIEW_COUNT)
    return (
      <>
        <p className="rgp-step-note">
          {active.title} · {fmtRange(active.startDate, iterationEndDate(active))}
        </p>
        {writes.length === 0 ? (
          <p className="rgp-step-note" role="status">
            Nothing is open to move.
          </p>
        ) : (
          <>
            <FormControl>
              <FormControl.Label>Open items will be moved to</FormControl.Label>
              <Select value={next.id} onChange={(e) => setTargetId(e.currentTarget.value)} block>
                {later.map((i) => (
                  <Select.Option key={i.id} value={i.id}>
                    {i.title} ({fmtRange(i.startDate, iterationEndDate(i))})
                  </Select.Option>
                ))}
              </Select>
            </FormControl>
            <p className="rgp-step-note">
              {plural(writes.length, 'open item')} will move to {next.title}. Done items remain in{' '}
              {active.title}.
            </p>
            <ul className="rgp-step-list">
              {shown.map((w, i) => (
                <li key={i}>{w.label}</li>
              ))}
            </ul>
            {writes.length > shown.length ? (
              <p className="rgp-step-note">+{writes.length - shown.length} more</p>
            ) : null}
          </>
        )}
      </>
    )
  }

  return (
    <>
      {body()}
      <StepFoot onCancel={props.onBack}>
        <Button size="small" variant="danger" disabled={!canConfirm} onClick={confirm}>
          End sprint
        </Button>
      </StepFoot>
    </>
  )
}

// --- the header button ------------------------------------------------------------------------

/** GitHub's own status-update button. Its wrapper's parent is the header's actions container. */
const ANCHOR = 'button[data-telemetry-action="projects.header.view_status_updates"]'

/** A Primer button, not a copy of GitHub's markup. It opens the anchored Sprint overlay. */
function SprintButton(): ReactNode {
  const overlayOpen = useSprintOpen()
  const step = usePaletteStep()
  const open = overlayOpen || step?.kind === 'sprint'
  return (
    <Button
      size="medium"
      variant={open ? 'default' : 'invisible'}
      aria-haspopup="dialog"
      aria-expanded={open}
      leadingVisual={IterationsIcon}
      onClick={(e) => {
        if (palette.snapshot()?.kind === 'sprint') palette.set(null)
        else sprintOverlay.toggle(e.currentTarget)
      }}
    >
      Sprint
    </Button>
  )
}

/** The Sprint panel anchored under the header Sprint button, with no "0 selected" bar. */
export function SprintPanel(): ReactNode {
  const open = useSprintOpen()
  const { projectId, fields } = useProjectFields()
  const [busy, setBusy] = useState(false)
  const panelFocusRef = useRef<HTMLDivElement | null>(null)
  const wasOpen = useRef(false)
  const close = useCallback(() => {
    setBusy(false)
    sprintOverlay.set(false)
  }, [])

  // When opening the palette closes the Sprint overlay, Overlay's unmount cleanup returns
  // focus to the Sprint button; hand it back to the bar input when a palette step owns focus.
  useEffect(() => {
    const s = palette.snapshot()
    if (
      wasOpen.current &&
      !open &&
      s &&
      s.kind !== 'duplicate' &&
      !(s.kind === 'field' && isTyped(s.field)) &&
      document.activeElement === sprintOverlay.anchor()
    ) {
      document.querySelector<HTMLInputElement>('.rgp-bar-input')?.focus()
    }
    wasOpen.current = open
  }, [open])

  return (
    <AnchoredOverlay
      open={open}
      renderAnchor={null}
      anchorRef={sprintOverlay.ref}
      onClose={close}
      side="outside-bottom"
      align="end"
      width="auto"
      focusTrapSettings={{ initialFocusRef: panelFocusRef }}
      overlayProps={{ className: 'rgp-sprint-overlay', initialFocusRef: panelFocusRef }}
    >
      <div className="rgp-sprint-panel" role="dialog" aria-label="Sprint">
        <div className="rgp-palette-head">
          <span className="rgp-palette-heading">Sprint</span>
        </div>
        {busy ? <BusyNote /> : null}
        <Sprint
          focusRef={panelFocusRef}
          projectId={projectId}
          fields={fields}
          step={{ kind: 'sprint' }}
          setStep={() => {}}
          query=""
          setQuery={() => {}}
          fieldsTruncated={false}
          items={[]}
          selected={new Set()}
          chips={[]}
          recent={[]}
          addChip={() => {}}
          close={close}
          active={0}
          setActive={() => {}}
          goTo={(next) => {
            if (!next || next.kind === 'root') close()
          }}
          busy={busy}
          setBusy={setBusy}
        />
      </div>
    </AnchoredOverlay>
  )
}

/** Keeps one Sprint button right before the status-update button's wrapper. It runs on every
 *  observer pass, since GitHub re-renders the header. With no anchor there is no button; the
 *  palette's Sprint row still works. */
export function syncSprintButton(): void {
  const wrapper = document.querySelector<HTMLElement>(ANCHOR)?.parentElement
  const host = wrapper?.parentElement
  if (!wrapper || !host) {
    // GitHub dropped the anchor but may have kept the header: take the button down with it.
    document.querySelector('.rgp-slot-sprint')?.remove()
    sprintOverlay.set(false, null)
    sweepSlots()
    return
  }
  syncSlot(
    host,
    'sprint',
    () => <SprintButton />,
    (slot) => {
      slot.classList.add('rgp-slot-sprint')
      host.insertBefore(slot, wrapper)
    },
  )
}
