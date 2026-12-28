import { Button, FormControl, TextInput } from '@primer/react'
import { TrashIcon } from '@primer/octicons-react'
import { type ReactNode, useEffect, useRef, useState } from 'react'
import { LOADING_NOTE, plural } from '@/lib/command-bar'
import {
  CONFIRM_WORD,
  DELETE_RUN,
  PREVIEW_COUNT,
  TYPED_CONFIRM_FROM,
  deleteConfirmed,
  snapshotDelete,
} from '@/lib/delete-plan'
import { snapshotStale } from '@/lib/review-snapshot'
import { selection } from '@/lib/selection-store'
import { type PaletteProps, StepBanner, StepFoot, runStep } from '@/ui/palette'

const STAYS = 'The issues and pull requests stay where they are.'
const LOST = "Their values in this project's fields are lost, and this cannot be undone."

/** Delete: one confirm step, no undo. What it lists and what Confirm sends are
 *  the snapshot taken when it opened, so a selection that moves underneath it
 *  can never widen or swap the delete. */
export function DeleteBody(props: PaletteProps): ReactNode {
  const [snapshot] = useState(() => snapshotDelete(props))
  const [typed, setTyped] = useState('')
  const [showAll, setShowAll] = useState(false)
  const cancelRef = useRef<HTMLButtonElement>(null)
  const wordRef = useRef<HTMLInputElement>(null)

  const count = snapshot.tasks.length
  const typedRequired = count >= TYPED_CONFIRM_FROM
  const stale = snapshotStale(snapshot, props)
  const canConfirm = !stale && deleteConfirmed(count, typed)

  // The safe choice has focus: Cancel, or the word field when typing is required.
  useEffect(() => {
    ;(typedRequired ? wordRef : cancelRef).current?.focus()
  }, [typedRequired])

  const back = () => props.goTo({ kind: 'root' })

  function confirm() {
    if (!canConfirm) return
    if (runStep(props, snapshot.tasks, DELETE_RUN)) selection.clear()
  }

  const titles = snapshot.tasks.map((t) => t.label)
  const shown = showAll ? titles : titles.slice(0, PREVIEW_COUNT)
  const hidden = titles.length - PREVIEW_COUNT
  const { pullRequests, unresolved } = snapshot

  return (
    <div className="rgp-delete">
      <p className="rgp-step-title">
        <TrashIcon size={14} />
        {count === 0 ? 'Nothing to remove' : `Remove ${plural(count, 'item')} from this project?`}
      </p>
      {stale ? (
        <div role="status">
          <StepBanner
            variant="warning"
            title="The selection changed. Go back and open Remove from project again."
          />
        </div>
      ) : null}
      {snapshot.projectId === undefined ? <p className="rgp-step-note">{LOADING_NOTE}</p> : null}
      {count > 0 ? (
        <>
          {stale ? (
            <p className="rgp-step-note">
              {STAYS} {LOST}
            </p>
          ) : (
            <StepBanner variant="warning" title={STAYS} description={LOST} />
          )}
          <ul className="rgp-step-list">
            {shown.map((title, i) => (
              <li key={i}>{title}</li>
            ))}
          </ul>
          {hidden > 0 ? (
            <Button size="small" variant="invisible" onClick={() => setShowAll(!showAll)}>
              {showAll ? 'Hide' : `Show ${hidden} more`}
            </Button>
          ) : null}
          {pullRequests > 0 ? (
            <p className="rgp-step-note">
              {pullRequests} of these{' '}
              {pullRequests === 1 ? 'is a pull request' : 'are pull requests'}.
            </p>
          ) : null}
        </>
      ) : null}
      {unresolved > 0 ? (
        <p className="rgp-step-note">
          {unresolved} selected {unresolved === 1 ? 'item is' : 'items are'} not loaded and will not
          be removed.
        </p>
      ) : null}
      {typedRequired ? (
        <FormControl>
          <FormControl.Label>
            Type <code>{CONFIRM_WORD}</code> to confirm
          </FormControl.Label>
          <TextInput
            ref={wordRef}
            block
            autoComplete="off"
            value={typed}
            onChange={(e) => setTyped(e.currentTarget.value)}
          />
        </FormControl>
      ) : null}
      <StepFoot cancelRef={cancelRef} onCancel={back}>
        <Button size="small" variant="danger" disabled={!canConfirm} onClick={confirm}>
          {count === 0 ? 'Remove' : `Remove ${plural(count, 'item')}`}
        </Button>
      </StepFoot>
    </div>
  )
}
