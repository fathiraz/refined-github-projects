import { ArrowRightIcon, LockIcon, RepoIcon } from '@primer/octicons-react'
import { Button, Flash, TextInput } from '@primer/react'
import { skipToken, useQuery } from '@tanstack/react-query'
import { Fragment, type KeyboardEvent, type ReactNode, useEffect, useRef, useState } from 'react'
import { PALETTE_ID, optionDomId, plural } from '@/lib/command-bar'
import { type TransferRepo, fetchOwnerRepos } from '@/lib/github'
import { snapshotStale } from '@/lib/review-snapshot'
import { selection } from '@/lib/selection-store'
import {
  SKIP_LABEL,
  TRANSFER_RUN,
  type TransferSnapshot,
  disabledReason,
  foreignIssues,
  pushRecent,
  repoOptions,
  snapshotTransfer,
  transferOwner,
} from '@/lib/transfer-plan'
import { enqueueWrites } from '@/lib/write-queue'
import { type PaletteProps, PaletteRow, goTo } from '@/ui/palette'

/** Destinations used this session, newest first. Module state: the palette
 *  unmounts when it closes, and the next Transfer should still lead with where
 *  the last one went. */
let recent: string[] = []

/** For tests. */
export function resetRecentRepos(): void {
  recent = []
}

const note = (text: string) => (
  <p className="rgp-transfer-note" role="status">
    {text}
  </p>
)

/** Transfer: pick a destination, review what moves and what does not, confirm.
 *  Picking a destination freezes a snapshot, and Confirm sends that snapshot's
 *  writes and nothing else, so a selection that moves underneath it can never
 *  widen or swap the transfer. */
export function TransferBody(props: PaletteProps): ReactNode {
  const { items, selected } = props
  const [search, setSearch] = useState('')
  const [cursor, setCursor] = useState<number | null>(null)
  const [snapshot, setSnapshot] = useState<TransferSnapshot | null>(null)
  const [showSkipped, setShowSkipped] = useState(false)
  const searchRef = useRef<HTMLInputElement>(null)
  const cancelRef = useRef<HTMLButtonElement>(null)

  // GitHub moves an issue inside one account, so only that account's repositories are offered.
  const owner = transferOwner(items, selected)
  const foreign = owner === null ? 0 : foreignIssues(items, selected, owner)
  const repos = useQuery({
    queryKey: ['ownerRepos', owner],
    queryFn: owner === null ? skipToken : () => fetchOwnerRepos(owner),
    // Read again on each visit: a repository the user just fixed or created on GitHub
    // should not stay greyed out or missing for the five minutes the shared client
    // would keep the last read.
    staleTime: 0,
  })
  const loaded = repos.data?.repos ?? []

  const options = repoOptions(loaded, search, recent)
  const pinned = search.trim() ? 0 : options.filter((r) => recent.includes(r.id)).length
  const pickable = (repo: TransferRepo) => disabledReason(repo) === null
  // The highlighted row: the arrows and the pointer move it, Enter or a click picks it.
  const at = cursor !== null && cursor < options.length ? cursor : options.findIndex(pickable)

  const eligible = snapshot?.tasks.length ?? 0
  const skipped = snapshot?.skipped ?? []
  const stale = snapshot !== null && snapshotStale(snapshot, props)
  const canConfirm = snapshot !== null && !stale && eligible > 0 && props.projectId !== undefined

  // The search box has focus; without issues there is nothing to search, so Cancel does.
  useEffect(() => {
    ;(searchRef.current ?? cancelRef.current)?.focus()
  }, [owner])

  const back = () => goTo(props, { kind: 'root' })

  function choose(repo: TransferRepo) {
    setSnapshot(
      snapshotTransfer({
        projectId: props.projectId,
        items,
        selected,
        target: repo,
        repos: loaded,
      }),
    )
    setCursor(options.indexOf(repo))
    setShowSkipped(false)
  }

  function confirm() {
    if (!snapshot || !canConfirm) return
    if (!enqueueWrites(snapshot.tasks, TRANSFER_RUN)) {
      props.setBusy(true)
      return
    }
    recent = pushRecent(recent, snapshot.target.id)
    props.close()
    selection.clear()
  }

  function onSearchKey(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter') {
      e.preventDefault()
      if (options[at] && pickable(options[at])) choose(options[at])
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      const step = e.key === 'ArrowDown' ? 1 : -1
      for (let i = at + step; i >= 0 && i < options.length; i += step) {
        if (pickable(options[i])) {
          setCursor(i)
          break
        }
      }
    }
  }

  /** What sits under the search box while the list loads, fails, is empty or has rows. A
   *  refresh that fails keeps the list it already has. */
  function rows(): ReactNode {
    if (!repos.data) {
      return repos.isError ? (
        <Flash variant="danger" role="alert">
          Could not load repositories.
        </Flash>
      ) : (
        note('Loading repositories…')
      )
    }
    if (repos.data.repos.length === 0) return note('No repositories found.')
    if (options.length === 0) return note('No repositories match.')
    return (
      <div
        id={PALETTE_ID}
        className="rgp-palette-list"
        role="listbox"
        aria-label="Destination repository"
      >
        {options.map((repo, i) => (
          <Fragment key={repo.id}>
            {pinned > 0 && i === 0 ? <div className="rgp-palette-group">Recent</div> : null}
            {pinned > 0 && i === pinned ? (
              <div className="rgp-palette-group">All repositories</div>
            ) : null}
            <PaletteRow
              id={repo.id}
              index={i}
              active={at}
              setActive={setCursor}
              tabIndex={-1}
              icon={
                repo.isPrivate ? (
                  <LockIcon size={14} aria-label="Private" />
                ) : (
                  <RepoIcon size={14} />
                )
              }
              label={repo.nameWithOwner}
              hint={disabledReason(repo) ?? undefined}
              disabled={!pickable(repo)}
              onSelect={() => choose(repo)}
            />
          </Fragment>
        ))}
      </div>
    )
  }

  function picker(): ReactNode {
    if (owner === null) {
      return note(
        props.projectId === undefined
          ? 'The project has not loaded yet.'
          : 'Select at least one issue. GitHub only transfers issues.',
      )
    }
    return (
      <>
        <div className="rgp-transfer-search">
          <TextInput
            ref={searchRef}
            block
            autoComplete="off"
            role="combobox"
            aria-expanded={options.length > 0}
            aria-controls={options.length > 0 ? PALETTE_ID : undefined}
            aria-activedescendant={options[at] ? optionDomId(options[at].id) : undefined}
            placeholder="Select a repository"
            aria-label="Search repositories"
            value={search}
            onChange={(e) => {
              setSearch(e.currentTarget.value)
              setCursor(null)
            }}
            onKeyDown={onSearchKey}
          />
        </div>
        {rows()}
        {repos.data?.truncated ? note('Showing the most recently pushed repositories only.') : null}
      </>
    )
  }

  const total = snapshot ? snapshot.keys.length : selected.size
  const confirmLabel = snapshot
    ? `Transfer ${plural(eligible, 'item')} to ${snapshot.target.nameWithOwner}${
        skipped.length > 0 ? ` (${eligible} of ${total})` : ''
      }`
    : `Transfer ${plural(total, 'item')}`

  return (
    <div
      className="rgp-transfer"
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return
        e.preventDefault()
        e.stopPropagation()
        back()
      }}
    >
      <p className="rgp-transfer-title">
        <ArrowRightIcon size={14} />
        Transfer {plural(selected.size, 'selected item')} to another repository.
      </p>
      {stale ? (
        <Flash variant="warning" role="status">
          The selection changed. Pick a destination again to review.
        </Flash>
      ) : null}
      {foreign > 0 ? (
        <Flash variant="warning" role="status">
          {foreign} selected {foreign === 1 ? 'issue belongs' : 'issues belong'} to another account
          and will be skipped.
        </Flash>
      ) : null}
      {picker()}
      {snapshot ? (
        <>
          {skipped.length > 0 ? (
            <Flash variant="warning" role="status">
              {plural(skipped.length, 'item')} cannot be transferred to{' '}
              {snapshot.target.nameWithOwner}.{' '}
              {eligible > 0
                ? `Proceed to transfer the remaining ${plural(eligible, 'eligible item')}.`
                : 'Nothing is left to transfer.'}
            </Flash>
          ) : null}
          {skipped.length > 0 ? (
            <Button
              size="small"
              variant="invisible"
              aria-expanded={showSkipped}
              onClick={() => setShowSkipped(!showSkipped)}
            >
              {showSkipped ? 'Hide details' : 'Show details'}
            </Button>
          ) : null}
          {showSkipped ? (
            <ul className="rgp-transfer-skipped">
              {skipped.map((s) => (
                <li key={s.key}>
                  {s.title} — {SKIP_LABEL[s.reason]}
                </li>
              ))}
            </ul>
          ) : null}
          {/* What GitHub's transfer page says, and nothing it does not:
              https://docs.github.com/en/issues/tracking-your-work-with-issues/administering-issues/transferring-an-issue-to-another-repository */}
          <div className="rgp-transfer-panel">
            <p className="rgp-transfer-panel-title">What happens on transfer</p>
            <ul>
              <li>GitHub transfers open issues.</li>
              <li>Comments and assignees are kept.</li>
              <li>
                Labels are kept when the destination has a label with the same name; milestones when
                it has one with the same name and due date.
              </li>
              <li>The old issue URL redirects to the new one.</li>
              <li>An issue in a private repository cannot be transferred to a public one.</li>
            </ul>
          </div>
        </>
      ) : null}
      <div className="rgp-palette-foot">
        <Button ref={cancelRef} size="small" variant="invisible" onClick={back}>
          Cancel
        </Button>
        <Button size="small" variant="primary" labelWrap disabled={!canConfirm} onClick={confirm}>
          {confirmLabel}
        </Button>
      </div>
    </div>
  )
}
