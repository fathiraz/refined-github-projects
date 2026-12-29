import { PlusIcon, XIcon } from '@primer/octicons-react'
import { Banner, Button, FormControl, Radio, RadioGroup, Select, TextInput } from '@primer/react'
import { useQueryClient } from '@tanstack/react-query'
import { type ReactNode, useEffect, useRef, useState } from 'react'
import { plural } from '@/lib/command-bar'
import type { ProjectField } from '@/lib/github'
import { advancedHint, hasAdvancedSettings } from '@/lib/sprint-plan'
import { type ExcludeCondition, type SprintSettings, sprintSettingsStorage } from '@/lib/storage'
import { StepFoot } from '@/ui/palette'

/** Where the project's settings sit in the query cache. */
export const settingsKey = (projectId: string | undefined) => ['sprintSettings', projectId]

const typeLabel = (f: ProjectField) => (f.dataType === 'TEXT' ? 'Text' : 'Single select')

const incomplete = (c: ExcludeCondition, fields: readonly ProjectField[]): boolean => {
  const field = fields.find((f) => f.id === c.fieldId)
  if (!field) return true
  return field.dataType === 'SINGLE_SELECT'
    ? !field.options.some((o) => o.id === c.optionId)
    : !c.optionName.trim()
}

export function SettingsForm(props: {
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
  const [tried, setTried] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const pendingRuleFocus = useRef<number | null>(null)
  const sprintRef = useRef<HTMLSelectElement | null>(null)
  const doneRef = useRef<HTMLSelectElement | null>(null)
  const doneTextRef = useRef<HTMLInputElement | null>(null)
  const firstRadioRef = useRef<HTMLInputElement | null>(null)
  const ruleFieldRefs = useRef(new Map<number, HTMLSelectElement | null>())
  const ruleValueRefs = useRef(new Map<number, HTMLSelectElement | HTMLInputElement | null>())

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

  const doneValid =
    doneField !== undefined &&
    (isText ? doneText.trim() !== '' : doneField.options.some((o) => o.id === doneOptionId))
  const badRuleIndex = rules.findIndex((c) => incomplete(c, doneFields))

  const focusRule = (idx: number) => {
    const bad = rules[idx]
    const focusTarget =
      bad && doneFields.some((f) => f.id === bad.fieldId)
        ? ruleValueRefs.current.get(idx)
        : ruleFieldRefs.current.get(idx)
    focusTarget?.focus()
  }

  useEffect(() => {
    if (!advancedOpen || pendingRuleFocus.current === null) return
    const idx = pendingRuleFocus.current
    pendingRuleFocus.current = null
    const bad = rules[idx]
    const focusTarget =
      bad &&
      props.fields.some(
        (f) => f.id === bad.fieldId && (f.dataType === 'SINGLE_SELECT' || f.dataType === 'TEXT'),
      )
        ? ruleValueRefs.current.get(idx)
        : ruleFieldRefs.current.get(idx)
    focusTarget?.focus()
  }, [advancedOpen, rules, props.fields])

  const hint = advancedHint({
    notStartedOptionName: notStarted?.name,
    excludeCount: rules.filter((c) => !incomplete(c, doneFields)).length,
    pointsFieldName: pointsField?.name,
  })

  const patchRule = (i: number, patch: Partial<ExcludeCondition>) =>
    setRules((now) => now.map((c, at) => (at === i ? { ...c, ...patch } : c)))

  async function save() {
    setTried(true)
    if (!sprintField) {
      sprintRef.current?.focus()
      return
    }
    if (!doneField) {
      doneRef.current?.focus()
      return
    }
    if (!doneValid) {
      ;(isText ? doneTextRef.current : firstRadioRef.current)?.focus()
      return
    }
    if (badRuleIndex !== -1) {
      if (advancedOpen) focusRule(badRuleIndex)
      else {
        pendingRuleFocus.current = badRuleIndex
        setAdvancedOpen(true)
      }
      return
    }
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
      excludeConditions: rules.map((c) =>
        c.fieldType === 'TEXT' ? { ...c, optionName: c.optionName.trim() } : c,
      ),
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
        <p className="rgp-step-note">Add an iteration field to this project to use sprints.</p>
        <StepFoot onCancel={props.onDone} />
      </>
    )
  }

  return (
    <>
      {error ? (
        <div role="alert">
          <Banner variant="critical" layout="compact" title={error} />
        </div>
      ) : null}
      <FormControl>
        <FormControl.Label>Sprint field</FormControl.Label>
        <Select
          ref={sprintRef}
          validationStatus={tried && !sprintField ? 'error' : undefined}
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
        {tried && !sprintField ? (
          <FormControl.Validation variant="error">Select a sprint field.</FormControl.Validation>
        ) : null}
        {sprintField ? (
          <FormControl.Caption>
            {plural(sprintField.options.length, 'upcoming iteration')}
          </FormControl.Caption>
        ) : null}
      </FormControl>

      <FormControl>
        <FormControl.Label>Field that marks an item done</FormControl.Label>
        <Select
          ref={doneRef}
          validationStatus={tried && !doneField ? 'error' : undefined}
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
        {tried && !doneField ? (
          <FormControl.Validation variant="error">Select a done field.</FormControl.Validation>
        ) : null}
      </FormControl>

      {doneField && !isText ? (
        <RadioGroup name="sprint-done-option">
          <RadioGroup.Label>Done means</RadioGroup.Label>
          {doneField.options.map((o, idx) => (
            <FormControl key={o.id}>
              <Radio
                ref={idx === 0 ? firstRadioRef : undefined}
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
          {tried && !doneValid ? (
            <RadioGroup.Validation variant="error">Choose a done option.</RadioGroup.Validation>
          ) : null}
        </RadioGroup>
      ) : null}

      {isText ? (
        <FormControl>
          <FormControl.Label>Done value</FormControl.Label>
          <TextInput
            ref={doneTextRef}
            validationStatus={tried && !doneValid ? 'error' : undefined}
            block
            autoComplete="off"
            placeholder="e.g. Done"
            value={doneText}
            onChange={(e) => setDoneText(e.currentTarget.value)}
          />
          {tried && !doneValid ? (
            <FormControl.Validation variant="error">Enter a done value.</FormControl.Validation>
          ) : null}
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
              <FormControl.Label>Count everything as done except (optional)</FormControl.Label>
              <Select
                value={notStartedId}
                onChange={(e) => setNotStartedId(e.currentTarget.value)}
                block
              >
                <Select.Option value="">None (only count the done value)</Select.Option>
                {doneField.options
                  .filter((o) => o.id !== doneOptionId)
                  .map((o) => (
                    <Select.Option key={o.id} value={o.id}>
                      {o.name}
                    </Select.Option>
                  ))}
              </Select>
              <FormControl.Caption>Leave empty to count only the done value.</FormControl.Caption>
            </FormControl>
          ) : null}

          <div className="rgp-sprint-rules">
            <span className="rgp-step-note">Leave these in the old sprint (optional)</span>
            {rules.length === 0 ? (
              <span className="rgp-step-note">
                No rules yet. Matching open items stay in the old sprint.
              </span>
            ) : null}
            {rules.map((c, i) => {
              const field = doneFields.find((f) => f.id === c.fieldId)
              return (
                <div key={i} className="rgp-sprint-rule">
                  <Select
                    ref={(el: HTMLSelectElement | null) => {
                      if (el) ruleFieldRefs.current.set(i, el)
                      else ruleFieldRefs.current.delete(i)
                    }}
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
                      ref={(el: HTMLSelectElement | null) => {
                        if (el) ruleValueRefs.current.set(i, el)
                        else ruleValueRefs.current.delete(i)
                      }}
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
                      ref={(el) => {
                        if (el) ruleValueRefs.current.set(i, el)
                        else ruleValueRefs.current.delete(i)
                      }}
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
                    aria-label="Remove rule"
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
              Add a rule
            </Button>
            {tried && badRuleIndex !== -1 ? (
              <FormControl.Validation variant="error">
                Complete or remove every rule.
              </FormControl.Validation>
            ) : null}
          </div>

          {numberFields.length > 0 ? (
            <FormControl>
              <FormControl.Label>Points field (optional)</FormControl.Label>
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

      <StepFoot onCancel={props.onDone}>
        <Button size="small" variant="primary" disabled={saving} onClick={() => void save()}>
          Save
        </Button>
      </StepFoot>
    </>
  )
}
