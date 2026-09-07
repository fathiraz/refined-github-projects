import { Button, Checkbox, FormControl, Spinner, TextInput } from '@primer/react'
import { CheckIcon, CopyIcon } from '@primer/octicons-react'
import { useQuery } from '@tanstack/react-query'
import { type ReactNode, useState } from 'react'
import { plural } from '@/lib/command-bar'
import { type DuplicateChoices, defaultChoices, duplicateTasks } from '@/lib/duplicate-plan'
import { NATIVE_FIELDS } from '@/lib/field-kinds'
import { fetchItemDetails, type ItemDetails } from '@/lib/item-details'
import { selection } from '@/lib/selection-store'
import { enqueueWrites } from '@/lib/write-queue'
import { FieldEditor } from '@/ui/field-editor'
import { type PaletteProps, goTo } from '@/ui/palette'

/** One row per carried-over section — absent data (no assignees, no parent,
 *  …) simply doesn't produce a row. Milestone is out of scope (deviation
 *  #10): `ItemDetails.milestone` exists only for the hovercard, not here. */
type BoolKey = Exclude<keyof DuplicateChoices, 'title'>
type Row = { key: BoolKey; label: string }

function rowsFor(d: ItemDetails): Row[] {
  const rows: Row[] = []
  if (d.body) rows.push({ key: 'body', label: 'Description' })
  if (d.assignees.length > 0) rows.push({ key: 'assignees', label: `Assignees ${d.assignees.length}` })
  if (d.labels.length > 0) rows.push({ key: 'labels', label: `Labels ${d.labels.length}` })
  if (d.issueType) rows.push({ key: 'issueType', label: `Issue type ${d.issueType.name}` })
  if (d.fieldValues.length > 0) rows.push({ key: 'fields', label: `Fields ${d.fieldValues.length}` })
  if (d.blockedBy.length > 0) rows.push({ key: 'blockedBy', label: `Blocked by ${d.blockedBy.length}` })
  if (d.blocking.length > 0) rows.push({ key: 'blocking', label: `Blocking ${d.blocking.length}` })
  return rows
}

/** Mockup 1e's summary line — recomputed from the live toggles, not just the
 *  defaults, so unchecking a box updates it immediately. */
function summary(rows: Row[], choices: DuplicateChoices): string {
  const on = rows.filter((r) => choices[r.key]).length
  if (on === rows.length) return 'Everything except parent'
  if (on === 0) return 'Nothing'
  return `${on} of ${plural(rows.length, 'section')}`
}

export function DuplicateBody(props: PaletteProps): ReactNode {
  const item = props.items.find((i) => props.selected.has(String(i.number)))
  const { data, isPending } = useQuery({
    queryKey: ['itemDetails', item?.itemId ?? null],
    queryFn: () => fetchItemDetails(item!.itemId),
    enabled: item !== undefined,
    staleTime: 5 * 60_000,
  })

  const [choices, setChoices] = useState<DuplicateChoices | null>(null)
  const [bodyOverride, setBodyOverride] = useState<string | null>(null)
  const [more, setMore] = useState(false)
  const [editingBody, setEditingBody] = useState(false)

  // Seed from the fetched details the first time they arrive; further
  // re-renders (e.g. after firing with "Create more") keep the user's edits.
  const live = choices ?? (data ? defaultChoices(data) : null)

  if (!item || isPending || !data || !live) {
    return (
      <div className="rgp-dup-loading">
        <Spinner size="small" />
      </div>
    )
  }

  const rows = rowsFor(data)
  const details = bodyOverride === null ? data : { ...data, body: bodyOverride }

  function toggle(key: BoolKey) {
    setChoices({ ...live!, [key]: !live![key] })
  }

  function fire() {
    if (!props.projectId) return
    const started = enqueueWrites(duplicateTasks(details, live!, props.projectId), {
      title: 'Duplicate',
      verb: 'Duplicating',
    })
    if (!started) {
      props.setBusy(true)
      return
    }
    selection.clear()
    if (more) {
      setChoices(defaultChoices(details))
      setBodyOverride(null)
    } else {
      props.close()
    }
  }

  return (
    <>
      <div className="rgp-dup-head">
        <CopyIcon size={14} />
        <span>Duplicate #{data.number}</span>
      </div>
      <FormControl>
        <FormControl.Label>Title</FormControl.Label>
        <TextInput
          block
          value={live.title}
          onChange={(e) => setChoices({ ...live, title: e.target.value })}
        />
      </FormControl>
      <div className="rgp-dup-summary">Carrying over — {summary(rows, live)}</div>
      <div className="rgp-dup-grid">
        {rows.map((r) => (
          <button
            key={r.key}
            type="button"
            className="rgp-dup-row"
            aria-pressed={live[r.key]}
            onClick={() => toggle(r.key)}
          >
            <span className="rgp-dup-check">{live[r.key] ? <CheckIcon size={12} /> : null}</span>
            <span>{r.label}</span>
          </button>
        ))}
        {data.parent ? (
          <button
            key="parent"
            type="button"
            className="rgp-dup-row"
            aria-pressed={live.parent}
            onClick={() => toggle('parent')}
          >
            <span className="rgp-dup-check">{live.parent ? <CheckIcon size={12} /> : null}</span>
            <span>
              Parent #{data.parent.number} {data.parent.title}
            </span>
          </button>
        ) : null}
      </div>
      {live.body ? (
        editingBody ? (
          <div className="rgp-chip-unfold">
            <FieldEditor
              field={NATIVE_FIELDS[1]}
              items={[item]}
              initial={{
                fieldId: NATIVE_FIELDS[1].id,
                fieldName: NATIVE_FIELDS[1].name,
                dataType: NATIVE_FIELDS[1].dataType,
                optionId: null,
                display: details.body,
              }}
              onCommit={(chip) => {
                setBodyOverride(chip.display)
                setEditingBody(false)
              }}
              onCancel={() => setEditingBody(false)}
            />
          </div>
        ) : (
          <button type="button" className="rgp-dup-edit-body" onClick={() => setEditingBody(true)}>
            Edit description before creating · same as source
          </button>
        )
      ) : null}
      <div className="rgp-palette-foot">
        <FormControl>
          <Checkbox checked={more} onChange={(e) => setMore(e.target.checked)} />
          <FormControl.Label>Create more</FormControl.Label>
        </FormControl>
        <Button size="small" variant="invisible" onClick={() => goTo(props, { kind: 'root' })}>
          Cancel
        </Button>
        <Button size="small" variant="primary" onClick={fire}>
          Duplicate
        </Button>
      </div>
    </>
  )
}
