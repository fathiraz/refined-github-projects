import { Button, FormControl, Radio, RadioGroup } from '@primer/react'
import {
  IssueClosedIcon,
  IssueReopenedIcon,
  SkipIcon,
  LockIcon,
  PinIcon,
  PinSlashIcon,
  UnlockIcon,
} from '@primer/octicons-react'
import { type ReactNode, useState } from 'react'
import {
  LOCK_REASONS,
  type LockReason,
  type MarkRow,
  type MarkVerb,
  markRows,
  verbQuery,
} from '@/lib/mark-verbs'
import { LOADING_NOTE, plural } from '@/lib/command-bar'
import type { ProjectItem } from '@/lib/github'
import { itemKey } from '@/lib/project-table-dom'
import { selection } from '@/lib/selection-store'
import type { QueueRun } from '@/lib/write-queue'
import { Group, OptionList, type PaletteProps, PaletteRow, StepFoot, runStep } from '@/ui/palette'

const SECTIONS: MarkRow['section'][] = ['Status', 'Visibility', 'Conversation']

/** Same six mutations, seven different queue cards — each verb narrates its own
 *  run instead of falling back to the generic "Bulk update" wording. */
/** Exclusive: Reopen, Pin, Unpin and Unlock keep the selection, so a second click while the
 *  first runs would queue the same items again. */
const RUN_LABELS: Record<MarkVerb, QueueRun> = {
  close: { title: 'Close', verb: 'Closing', exclusive: true },
  notPlanned: { title: 'Close as not planned', verb: 'Closing', exclusive: true },
  reopen: { title: 'Reopen', verb: 'Reopening', exclusive: true },
  pin: { title: 'Pin', verb: 'Pinning', exclusive: true },
  unpin: { title: 'Unpin', verb: 'Unpinning', exclusive: true },
  lock: { title: 'Lock', verb: 'Locking', exclusive: true },
  unlock: { title: 'Unlock', verb: 'Unlocking', exclusive: true },
}

/** Pull requests can be locked; every other verb's mutation takes an issue id. */
const takesPullRequests = (verb: MarkVerb): boolean => verb === 'lock' || verb === 'unlock'

function loadedItems(props: PaletteProps): ProjectItem[] {
  const byKey = new Map(props.items.map((i) => [itemKey(i), i]))
  return [...props.selected].flatMap((k) => byKey.get(k) ?? [])
}

/** Open and closed come from each loaded item's own state. An item that has not
 *  loaded is unknown, so Close and Reopen stay offered, uncounted. */
function statusCounts(loaded: ProjectItem[], selected: number) {
  const open = loaded.filter((i) => i.state === 'OPEN').length
  const closed = loaded.filter((i) => i.state && i.state !== 'OPEN').length
  return { open, closed, unknown: selected - open - closed }
}

const CLOSE_REASON = { close: 'COMPLETED', notPlanned: 'NOT_PLANNED' } as const

/** Every row but Lock fires straight through here; Lock's own footer button
 *  calls this too, once a reason is picked. `contentId` — not `itemId` — is
 *  what the six mark mutations take (see github.ts's `ProjectItem`). */
function fire(props: PaletteProps, verb: MarkVerb, reason?: LockReason): void {
  const picked = loadedItems(props).filter((i) => takesPullRequests(verb) || i.typename === 'Issue')
  // Nothing to send (not loaded, or pull requests only): the step's own note already says why.
  if (picked.length === 0) return
  const started = runStep(
    props,
    picked.map((item) => ({
      query: verbQuery(verb),
      variables: {
        id: item.contentId,
        ...(verb === 'close' || verb === 'notPlanned'
          ? { reason: CLOSE_REASON[verb] }
          : reason
            ? { reason }
            : {}),
      },
      label: item.title,
    })),
    RUN_LABELS[verb],
  )
  // Closing and locking take the items out of play; the rest keep the selection for the next verb.
  if (started && (verb === 'close' || verb === 'notPlanned' || verb === 'lock')) selection.clear()
}

const NotLoaded = () => <p className="rgp-step-note rgp-mark-note">{LOADING_NOTE}</p>

function VerbIcon({ verb }: { verb: MarkVerb }) {
  switch (verb) {
    case 'close':
      return <IssueClosedIcon size={14} />
    case 'notPlanned':
      return <SkipIcon size={14} />
    case 'reopen':
      return <IssueReopenedIcon size={14} />
    case 'pin':
      return <PinIcon size={14} />
    case 'unpin':
      return <PinSlashIcon size={14} />
    case 'lock':
      return <LockIcon size={14} />
    case 'unlock':
      return <UnlockIcon size={14} />
  }
}

/** Mark: every row fires its own mutation immediately on click — the only
 *  flow with no Apply. Lock is the one row that doesn't fire here; it drills
 *  into the reason step below instead. */
export function markBody(props: PaletteProps): ReactNode {
  const loaded = loadedItems(props)
  const rows = markRows(statusCounts(loaded, props.selected.size))
  const pullRequests = loaded.filter((i) => i.typename !== 'Issue').length

  return (
    <>
      {loaded.length === 0 ? <NotLoaded /> : null}
      {pullRequests > 0 ? (
        <p className="rgp-step-note rgp-mark-note">
          {plural(pullRequests, 'pull request')} in the selection will be skipped: only Lock and
          Unlock apply to pull requests.
        </p>
      ) : null}
      <OptionList label="Mark as">
        {SECTIONS.map((section) => {
          const sectionRows = rows.filter((r) => r.section === section)
          if (sectionRows.length === 0) return null
          return (
            <Group key={section} label={section}>
              {sectionRows.map((row) => (
                <PaletteRow
                  key={row.verb}
                  id={row.verb}
                  index={rows.indexOf(row)}
                  active={props.active}
                  setActive={props.setActive}
                  icon={<VerbIcon verb={row.verb} />}
                  label={row.label}
                  kbd={props.showSingleKey === false ? undefined : row.kbd}
                  onSelect={() =>
                    row.verb === 'lock' ? props.goTo({ kind: 'lock' }) : fire(props, row.verb)
                  }
                />
              ))}
            </Group>
          )
        })}
      </OptionList>
    </>
  )
}

const LOCK_CHOICES = [{ value: '', label: 'No reason' }, ...LOCK_REASONS] as const

/** Lock: the one row that needs input before it fires — a reason, defaulted
 *  to "No reason" (what v1 always sent) so the footer button is never disabled. */
export function LockBody(props: PaletteProps): ReactNode {
  const [reason, setReason] = useState<LockReason | ''>('')
  const locking = loadedItems(props).length

  return (
    <>
      <p className="rgp-palette-lock-warning">
        Other users can't add new comments until the conversation is unlocked.
      </p>
      {locking === 0 ? (
        <NotLoaded />
      ) : (
        <p className="rgp-step-note">Lock {plural(locking, 'conversation')}</p>
      )}
      <div className="rgp-palette-lock-reasons">
        <RadioGroup name="lock-reason">
          <RadioGroup.Label visuallyHidden>Lock reason</RadioGroup.Label>
          {LOCK_CHOICES.map((r) => (
            <FormControl key={r.value}>
              <Radio
                value={r.value}
                checked={reason === r.value}
                onChange={() => setReason(r.value)}
              />
              <FormControl.Label>{r.label}</FormControl.Label>
            </FormControl>
          ))}
        </RadioGroup>
      </div>
      <StepFoot onCancel={() => props.goTo({ kind: 'mark' })}>
        <Button
          size="small"
          variant="primary"
          onClick={() => fire(props, 'lock', reason || undefined)}
        >
          Lock conversations
        </Button>
      </StepFoot>
    </>
  )
}
