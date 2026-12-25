import { PeopleIcon } from '@primer/octicons-react'
import {
  Avatar,
  Button,
  Checkbox,
  Flash,
  FormControl,
  Radio,
  RadioGroup,
  Spinner,
  TextInput,
} from '@primer/react'
import { useQuery } from '@tanstack/react-query'
import { type ReactNode, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { plural } from '@/lib/command-bar'
import { distinctRepos } from '@/lib/field-kinds'
import type { FieldOption } from '@/lib/github'
import { itemKey } from '@/lib/project-table-dom'
import { type Strategy, assignRun, assignTasks, distribute } from '@/lib/random-assign-plan'
import { snapshotStale } from '@/lib/review-snapshot'
import { enqueueWrites } from '@/lib/write-queue'
import { RepoScopeWarning, fetchRepoOptions } from '@/ui/field-editor'
import { type PaletteProps } from '@/ui/palette'

const STRATEGIES: { value: Strategy; label: string; help: string }[] = [
  { value: 'balanced', label: 'Balanced', help: 'Equal load across assignees.' },
  { value: 'random', label: 'Random', help: 'Pure random pick per item.' },
  { value: 'round-robin', label: 'Round-robin', help: 'Cycle through assignees in order.' },
]

/** Random assign: pick people, preview the split, Apply. The split on screen is a
 *  `useMemo` keyed on what shapes it, and Apply sends that same map, so a re-render
 *  can never roll again. Shuffle bumps `nonce`, the one thing that re-rolls it. The
 *  items are frozen when the step opens, so a selection that moves underneath it
 *  disables Apply instead of widening the write. */
export function AssignBody(props: PaletteProps): ReactNode {
  const [snapshot] = useState(() => ({
    projectId: props.projectId,
    keys: [...props.selected],
    items: props.items.filter((i) => props.selected.has(itemKey(i))),
  }))
  const [picked, setPicked] = useState<FieldOption[]>([])
  const [search, setSearch] = useState('')
  const [strategy, setStrategy] = useState<Strategy>('balanced')
  const [keepExisting, setKeepExisting] = useState(false)
  const [nonce, setNonce] = useState(0)
  const searchRef = useRef<HTMLInputElement>(null)

  const { items } = snapshot
  const repos = distinctRepos(items)
  const single = repos.length === 1
  const [owner, name] = single ? repos[0].repo.split('/') : ['', '']

  const deferred = useDeferredValue(search)
  const people = useQuery({
    queryKey: ['repoOptions', 'RGP_ASSIGNEES', owner, name, deferred],
    queryFn: () => fetchRepoOptions('RGP_ASSIGNEES', owner, name, deferred),
    enabled: single,
  })

  const plan = useMemo(
    () =>
      distribute(
        strategy,
        items,
        picked.map((p) => p.id),
      ),
    // `nonce` is the Shuffle button: same inputs, a new roll.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [strategy, items, picked, nonce],
  )
  const tasks = useMemo(() => assignTasks(plan, keepExisting), [plan, keepExisting])

  const stale = snapshotStale(snapshot, props)
  const canApply = !stale && tasks.length > 0 && props.projectId !== undefined

  useEffect(() => {
    searchRef.current?.focus()
  }, [])

  const back = () => props.goTo({ kind: 'root' })

  function apply() {
    if (!canApply) return
    if (!enqueueWrites(tasks, assignRun(keepExisting))) {
      props.setBusy(true)
      return
    }
    // The selection stays: the user may want to act on the same items next.
    props.close()
  }

  const toggle = (option: FieldOption) =>
    setPicked((now) =>
      now.some((p) => p.id === option.id)
        ? now.filter((p) => p.id !== option.id)
        : [...now, option],
    )

  const rows = [...picked, ...(people.data ?? []).filter((o) => !picked.some((p) => p.id === o.id))]

  function list(): ReactNode {
    if (people.isPending && rows.length === 0) {
      return (
        <p className="rgp-step-note">
          <Spinner size="small" /> Loading people…
        </p>
      )
    }
    const failed = people.isError ? (
      <Flash variant="danger" role="alert">
        Could not load the repository's people.
      </Flash>
    ) : null
    if (rows.length === 0)
      return (
        failed ?? (
          <p className="rgp-step-note">
            No people match in {owner}/{name}.
          </p>
        )
      )
    return (
      <>
        {failed}
        <div className="rgp-assign-list" role="group" aria-label="Assignees">
          {rows.map((o) => {
            const isPicked = picked.some((p) => p.id === o.id)
            const count = plan.get(o.id)?.length ?? 0
            return (
              <label key={o.id} className="rgp-assign-row">
                <Checkbox checked={isPicked} onChange={() => toggle(o)} />
                {o.avatarUrl ? <Avatar src={o.avatarUrl} size={20} alt="" /> : null}
                <span className="rgp-assign-name">{o.name}</span>
                {isPicked ? (
                  <span className="rgp-assign-count">{plural(count, 'item')}</span>
                ) : null}
              </label>
            )
          })}
        </div>
      </>
    )
  }

  const applyLabel = `Assign ${picked.length} ${picked.length === 1 ? 'person' : 'people'}`
  const strategyLabel = STRATEGIES.find((s) => s.value === strategy)!.label

  return (
    <div
      className="rgp-assign"
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return
        e.preventDefault()
        e.stopPropagation()
        back()
      }}
    >
      <p className="rgp-step-title">
        <PeopleIcon size={14} />
        Spread {plural(items.length, 'selected item')} across the people you pick.
      </p>
      {stale ? (
        <Flash variant="warning" role="status">
          The selection changed. Open Random assign again to review.
        </Flash>
      ) : null}
      {items.length < snapshot.keys.length ? (
        <p className="rgp-step-note" role="status">
          {plural(snapshot.keys.length - items.length, 'selected item')} not loaded yet; they are
          skipped.
        </p>
      ) : null}
      {repos.length === 0 ? (
        <Flash variant="warning">No repository in this selection.</Flash>
      ) : repos.length > 1 ? (
        <RepoScopeWarning name="Assignees" repos={repos.length} />
      ) : (
        <>
          <TextInput
            ref={searchRef}
            block
            autoComplete="off"
            placeholder="Filter assignees…"
            aria-label="Filter assignees"
            value={search}
            onChange={(e) => setSearch(e.currentTarget.value)}
          />
          {list()}
          <details className="rgp-assign-strategy">
            <summary>Distribution: {strategyLabel}</summary>
            <RadioGroup name="assign-strategy">
              <RadioGroup.Label visuallyHidden>Distribution</RadioGroup.Label>
              {STRATEGIES.map((s) => (
                <FormControl key={s.value}>
                  <Radio
                    value={s.value}
                    checked={strategy === s.value}
                    onChange={() => setStrategy(s.value)}
                  />
                  <FormControl.Label>{s.label}</FormControl.Label>
                  <FormControl.Caption>{s.help}</FormControl.Caption>
                </FormControl>
              ))}
            </RadioGroup>
          </details>
          <FormControl>
            <Checkbox checked={keepExisting} onChange={(e) => setKeepExisting(e.target.checked)} />
            <FormControl.Label>Preserve existing assignees</FormControl.Label>
          </FormControl>
        </>
      )}
      <div className="rgp-palette-foot">
        <Button size="small" variant="invisible" onClick={back}>
          Cancel
        </Button>
        <Button
          size="small"
          disabled={strategy === 'round-robin' || picked.length === 0}
          onClick={() => setNonce(nonce + 1)}
        >
          Shuffle
        </Button>
        <Button size="small" variant="primary" labelWrap disabled={!canApply} onClick={apply}>
          {applyLabel}
        </Button>
      </div>
    </div>
  )
}
