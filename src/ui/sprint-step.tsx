import { IterationsIcon, PlusIcon, XIcon } from '@primer/octicons-react'
import {
  Button,
  Flash,
  FormControl,
  ProgressBar,
  Radio,
  RadioGroup,
  Select,
  Spinner,
  TextInput,
} from '@primer/react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { type ReactNode, useMemo, useState } from 'react'
import { plural } from '@/lib/command-bar'
import { type ProjectField, fetchSprintData } from '@/lib/github'
import { contextFromUrl } from '@/lib/project-table-dom'
import {
  SPRINT_RUN,
  activeIteration,
  advancedHint,
  daysLeft,
  fmt,
  fmtRange,
  futureIterations,
  hasAdvancedSettings,
  iterationEndDate,
  nearestUpcoming,
  pickSettings,
  planEndSprint,
  sprintProgress,
  todayUtc,
  v1SettingsKey,
} from '@/lib/sprint-plan'
import {
  type ExcludeCondition,
  type SprintSettings,
  sprintSettingsStorage,
  v1SprintSettingsStorage,
} from '@/lib/storage'
import { enqueueWrites, useQueueState } from '@/lib/write-queue'
import { type PaletteProps } from '@/ui/palette'

type View = 'main' | 'settings' | 'end'

/** Titles shown in End Sprint's preview before "N more". */
const PREVIEW_COUNT = 5

const settingsKey = (projectId: string | undefined) => ['sprintSettings', projectId]

/** Sprint: settings, progress and End Sprint in one step. The views are local state, so Back and
 *  Escape step out of a view before they leave the palette. Keyed by the project: a project change
 *  drops whatever view was open, End Sprint's preview included, and starts again at the progress. */
export function SprintBody(props: PaletteProps): ReactNode {
  return <Sprint key={props.projectId} {...props} />
}

function Sprint(props: PaletteProps): ReactNode {
  const { projectId, fields } = props
  const [view, setView] = useState<View>('main')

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
      return <p className="rgp-step-note">The project has not loaded yet.</p>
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
          <p className="rgp-step-note">Each GitHub project has its own sprint configuration.</p>
          <div className="rgp-palette-foot">
            <Button size="small" variant="primary" onClick={() => setView('settings')}>
              Set Up Sprint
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

// --- settings ---------------------------------------------------------------------------------

const typeLabel = (f: ProjectField) => (f.dataType === 'TEXT' ? 'Text' : 'Single select')

const incomplete = (c: ExcludeCondition, fields: readonly ProjectField[]): boolean => {
  const field = fields.find((f) => f.id === c.fieldId)
  if (!field) return true
  return field.dataType === 'SINGLE_SELECT' ? !c.optionId : !c.optionName.trim()
}

function SettingsForm(props: {
  projectId: string
  fields: ProjectField[]
  current: SprintSettings | null
  onDone: () => void
}): ReactNode {
  const { current } = props
  const client = useQueryClient()
  const [sprintFieldId, setSprintFieldId] = useState(current?.sprintFieldId ?? '')
  const [doneFieldId, setDoneFieldId] = useState(current?.doneFieldId ?? '')
  const [doneOptionId, setDoneOptionId] = useState(current?.doneOptionId ?? '')
  const [doneText, setDoneText] = useState(
    current?.doneFieldType === 'TEXT' ? current.doneOptionName : '',
  )
  const [rules, setRules] = useState<ExcludeCondition[]>(current?.excludeConditions ?? [])
  const [pointsFieldId, setPointsFieldId] = useState(current?.pointsFieldId ?? '')
  const [notStartedId, setNotStartedId] = useState(current?.notStartedOptionId ?? '')
  const [advancedOpen, setAdvancedOpen] = useState(() => hasAdvancedSettings(current))
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const iterationFields = props.fields.filter((f) => f.dataType === 'ITERATION')
  const doneFields = props.fields.filter(
    (f) => f.dataType === 'SINGLE_SELECT' || f.dataType === 'TEXT',
  )
  const numberFields = props.fields.filter((f) => f.dataType === 'NUMBER')
  const sprintField = iterationFields.find((f) => f.id === sprintFieldId)
  const doneField = doneFields.find((f) => f.id === doneFieldId)
  const pointsField = numberFields.find((f) => f.id === pointsFieldId)
  const notStarted = doneField?.options.find((o) => o.id === notStartedId)
  const isText = doneField?.dataType === 'TEXT'

  const canSave =
    sprintField !== undefined &&
    doneField !== undefined &&
    (isText ? doneText.trim() !== '' : doneOptionId !== '') &&
    !rules.some((c) => incomplete(c, doneFields))

  const hint = advancedHint({
    notStartedOptionName: notStarted?.name,
    excludeCount: rules.filter((c) => !incomplete(c, doneFields)).length,
    pointsFieldName: pointsField?.name,
  })

  const patchRule = (i: number, patch: Partial<ExcludeCondition>) =>
    setRules((now) => now.map((c, at) => (at === i ? { ...c, ...patch } : c)))

  async function save() {
    if (!canSave || !sprintField || !doneField) return
    setSaving(true)
    const settings: SprintSettings = {
      sprintFieldId,
      sprintFieldName: sprintField.name,
      doneFieldId,
      doneFieldName: doneField.name,
      doneFieldType: isText ? 'TEXT' : 'SINGLE_SELECT',
      doneOptionId: isText ? '' : doneOptionId,
      doneOptionName: isText
        ? doneText.trim()
        : (doneField.options.find((o) => o.id === doneOptionId)?.name ?? ''),
      excludeConditions: rules,
      pointsFieldId: pointsField?.id,
      pointsFieldName: pointsField?.name,
      notStartedOptionId: notStarted?.id,
      notStartedOptionName: notStarted?.name,
    }
    try {
      await sprintSettingsStorage.setValue({
        ...(await sprintSettingsStorage.getValue()),
        [props.projectId]: settings,
      })
      client.setQueryData(settingsKey(props.projectId), settings)
      props.onDone()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
      setSaving(false)
    }
  }

  if (iterationFields.length === 0) {
    return (
      <>
        <p className="rgp-step-note">This project has no iteration fields.</p>
        <div className="rgp-palette-foot">
          <Button size="small" variant="invisible" onClick={props.onDone}>
            Cancel
          </Button>
        </div>
      </>
    )
  }

  return (
    <>
      <p className="rgp-step-title">
        <IterationsIcon size={14} />
        Sprint settings
      </p>
      {error ? <Flash variant="danger">{error}</Flash> : null}
      <FormControl>
        <FormControl.Label>Sprint field (Iteration)</FormControl.Label>
        <Select
          value={sprintFieldId}
          onChange={(e) => setSprintFieldId(e.currentTarget.value)}
          block
        >
          <Select.Option value="">Select a field…</Select.Option>
          {iterationFields.map((f) => (
            <Select.Option key={f.id} value={f.id}>
              {f.name}
            </Select.Option>
          ))}
        </Select>
        {sprintField ? (
          <FormControl.Caption>
            {plural(sprintField.options.length, 'upcoming iteration')}
          </FormControl.Caption>
        ) : null}
      </FormControl>

      <FormControl>
        <FormControl.Label>Done condition field</FormControl.Label>
        <Select
          value={doneFieldId}
          onChange={(e) => {
            setDoneFieldId(e.currentTarget.value)
            setDoneOptionId('')
            setNotStartedId('')
          }}
          block
        >
          <Select.Option value="">Select a field…</Select.Option>
          {doneFields.map((f) => (
            <Select.Option key={f.id} value={f.id}>
              {f.name} ({typeLabel(f)})
            </Select.Option>
          ))}
        </Select>
      </FormControl>

      {doneField && !isText ? (
        <RadioGroup name="sprint-done-option">
          <RadioGroup.Label>Done option</RadioGroup.Label>
          {doneField.options.map((o) => (
            <FormControl key={o.id}>
              <Radio
                value={o.id}
                checked={doneOptionId === o.id}
                onChange={() => {
                  setDoneOptionId(o.id)
                  // The done option cannot also be the one that means "not started".
                  if (notStartedId === o.id) setNotStartedId('')
                }}
              />
              <FormControl.Label>{o.name}</FormControl.Label>
            </FormControl>
          ))}
        </RadioGroup>
      ) : null}

      {isText ? (
        <FormControl>
          <FormControl.Label>Done value</FormControl.Label>
          <TextInput
            block
            autoComplete="off"
            placeholder="e.g. Done"
            value={doneText}
            onChange={(e) => setDoneText(e.currentTarget.value)}
          />
        </FormControl>
      ) : null}

      <details
        className="rgp-sprint-advanced"
        open={advancedOpen}
        onToggle={(e) => setAdvancedOpen(e.currentTarget.open)}
      >
        <summary>
          Advanced settings
          {!advancedOpen && hint ? <span className="rgp-sprint-hint">{hint}</span> : null}
        </summary>
        <div className="rgp-sprint-advanced-body">
          {doneField && !isText ? (
            <FormControl>
              <FormControl.Label>Not started option (optional)</FormControl.Label>
              <Select
                value={notStartedId}
                onChange={(e) => setNotStartedId(e.currentTarget.value)}
                block
              >
                <Select.Option value="">None (only count exact done option)</Select.Option>
                {doneField.options
                  .filter((o) => o.id !== doneOptionId)
                  .map((o) => (
                    <Select.Option key={o.id} value={o.id}>
                      {o.name}
                    </Select.Option>
                  ))}
              </Select>
              <FormControl.Caption>
                When set, every status except this one counts as done, not just the done option.
              </FormControl.Caption>
            </FormControl>
          ) : null}

          <div className="rgp-sprint-rules">
            <span className="rgp-step-note">Exclude from migration (optional)</span>
            {rules.length === 0 ? (
              <span className="rgp-step-note">
                No exclusion rules yet. Matching open items stay in the ended sprint.
              </span>
            ) : null}
            {rules.map((c, i) => {
              const field = doneFields.find((f) => f.id === c.fieldId)
              return (
                <div key={i} className="rgp-sprint-rule">
                  <Select
                    aria-label="Exclusion field"
                    value={c.fieldId}
                    onChange={(e) => {
                      const f = doneFields.find((x) => x.id === e.currentTarget.value)
                      patchRule(i, {
                        fieldId: e.currentTarget.value,
                        fieldName: f?.name ?? '',
                        fieldType: f?.dataType === 'TEXT' ? 'TEXT' : 'SINGLE_SELECT',
                        optionId: '',
                        optionName: '',
                      })
                    }}
                  >
                    <Select.Option value="">Select field…</Select.Option>
                    {doneFields.map((f) => (
                      <Select.Option key={f.id} value={f.id}>
                        {f.name} ({typeLabel(f)})
                      </Select.Option>
                    ))}
                  </Select>
                  {field?.dataType === 'SINGLE_SELECT' ? (
                    <Select
                      aria-label="Exclusion option"
                      value={c.optionId}
                      onChange={(e) =>
                        patchRule(i, {
                          optionId: e.currentTarget.value,
                          optionName:
                            field.options.find((o) => o.id === e.currentTarget.value)?.name ?? '',
                        })
                      }
                    >
                      <Select.Option value="">Select option…</Select.Option>
                      {field.options.map((o) => (
                        <Select.Option key={o.id} value={o.id}>
                          {o.name}
                        </Select.Option>
                      ))}
                    </Select>
                  ) : null}
                  {field?.dataType === 'TEXT' ? (
                    <TextInput
                      aria-label="Exclusion text"
                      autoComplete="off"
                      placeholder="Exact text value"
                      value={c.optionName}
                      onChange={(e) =>
                        patchRule(i, { optionName: e.currentTarget.value, optionId: '' })
                      }
                    />
                  ) : null}
                  <Button
                    size="small"
                    variant="invisible"
                    aria-label="Remove exclusion"
                    onClick={() => setRules((now) => now.filter((_, at) => at !== i))}
                  >
                    <XIcon size={12} />
                  </Button>
                </div>
              )
            })}
            <Button
              size="small"
              leadingVisual={PlusIcon}
              onClick={() =>
                setRules((now) => [
                  ...now,
                  {
                    fieldId: '',
                    fieldName: '',
                    fieldType: 'SINGLE_SELECT',
                    optionId: '',
                    optionName: '',
                  },
                ])
              }
            >
              Add exclusion
            </Button>
          </div>

          {numberFields.length > 0 ? (
            <FormControl>
              <FormControl.Label>Story points field (optional)</FormControl.Label>
              <Select
                value={pointsFieldId}
                onChange={(e) => setPointsFieldId(e.currentTarget.value)}
                block
              >
                <Select.Option value="">None</Select.Option>
                {numberFields.map((f) => (
                  <Select.Option key={f.id} value={f.id}>
                    {f.name}
                  </Select.Option>
                ))}
              </Select>
              <FormControl.Caption>Adds a points bar to the sprint progress.</FormControl.Caption>
            </FormControl>
          ) : null}
        </div>
      </details>

      <div className="rgp-palette-foot">
        <Button size="small" variant="invisible" onClick={props.onDone}>
          Cancel
        </Button>
        <Button
          size="small"
          variant="primary"
          disabled={!canSave || saving}
          onClick={() => void save()}
        >
          Save Settings
        </Button>
      </div>
    </>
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
    gcTime: 0,
    staleTime: 0,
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
        <Flash variant="warning" role="alert">
          Could not load sprint progress. {read.error instanceof Error ? read.error.message : ''}
        </Flash>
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
          Wait for the current run to finish before ending the sprint.
        </p>
      ) : null}
      <div className="rgp-palette-foot">
        <Button size="small" onClick={props.onSettings}>
          Settings
        </Button>
        {active ? (
          <Button size="small" variant="danger" disabled={live} onClick={props.onEnd}>
            End Sprint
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
  const palette = props.props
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
    if (!enqueueWrites(writes, SPRINT_RUN)) {
      palette.setBusy(true)
      return
    }
    palette.close()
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
        <Flash variant="danger" role="alert">
          {read.error instanceof Error ? read.error.message : 'Could not read the sprint.'}
        </Flash>
      )
    }
    if ('error' in result) {
      return result.error === 'no-active-sprint' ? (
        <Flash variant="warning">No active sprint.</Flash>
      ) : (
        <Flash variant="warning">
          No upcoming sprint — create one in GitHub&apos;s iteration settings first.
        </Flash>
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
            Done! All items are finished.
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
      <p className="rgp-step-title">
        <IterationsIcon size={14} />
        End Sprint
      </p>
      {body()}
      <div className="rgp-palette-foot">
        <Button size="small" variant="invisible" onClick={props.onBack}>
          Cancel
        </Button>
        <Button size="small" variant="danger" disabled={!canConfirm} onClick={confirm}>
          End Sprint
        </Button>
      </div>
    </>
  )
}
