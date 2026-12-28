import {
  Avatar,
  Button,
  FormControl,
  IconButton,
  SegmentedControl,
  Spinner,
  TextInput,
  Textarea,
} from '@primer/react'
import {
  BoldIcon,
  CodeIcon,
  ItalicIcon,
  LinkIcon,
  QuoteIcon,
} from '@primer/octicons-react'
import { useQuery } from '@tanstack/react-query'
import {
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
  useDeferredValue,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import {
  LOADING_NOTE,
  type Chip,
  chipOfOption,
  chipOfValue,
  filterOptions,
  optionDomId,
  parseValue,
} from '@/lib/command-bar'
import { hexSwatch, optionSwatch } from '@/lib/field-colors'
import { REPO_SCOPED, distinctRepos, editorOf, isMulti } from '@/lib/field-kinds'
import {
  type FieldOption,
  type ProjectField,
  type ProjectItem,
  REPO_ASSIGNEES,
  REPO_ISSUE_TYPES,
  REPO_LABELS,
  SEARCH_ISSUES,
} from '@/lib/github'
import { request } from '@/lib/query-client'
import { OptionList, PaletteRow, StepFoot } from '@/ui/palette'

/** Set only when the command bar's own `<input>` is what the user is typing
 *  into — the options list then filters and highlights from the bar's state
 *  instead of `FieldEditor`'s own `query`, which no `options` editor ever
 *  sets (that editor has no input of its own). Its presence is also what
 *  claims `PALETTE_ID`, so the chip row, duplicate and create-issue mounts
 *  never emit a second element under the id `aria-controls` points at. */
export interface BarControl {
  query: string
  active: number
  setActive: (i: number) => void
}

export interface FieldEditorProps {
  field: ProjectField
  /** The items the value will be written to — the repo scope and the issue
   *  search's exclusion list both come from here. */
  items: readonly ProjectItem[]
  /** Pre-filled value when re-opening an existing chip. */
  initial?: Chip
  onCommit: (chip: Chip) => void
  onCancel: () => void
  bar?: BarControl
  /** The selection has items the project has not resolved yet, so "no repository" is not
   *  known: the picker waits instead of blaming the selection. */
  pending?: boolean
}

/** Wrap the current selection, or insert the marker at the caret when nothing
 *  is selected, restoring the caret after paint. **Exported**, because
 *  rename-step's template token chips need exactly this (mockup 2e: "Chips
 *  insert at the caret, not the end").
 *
 *  Takes either element type: the markdown toolbar drives a `Textarea`, the
 *  token chips drive a `TextInput`. */
export function surround(
  el: HTMLInputElement | HTMLTextAreaElement,
  before: string,
  after = before,
): string {
  const { value } = el
  const s = el.selectionStart ?? value.length
  const e = el.selectionEnd ?? s
  requestAnimationFrame(() => el.setSelectionRange(s + before.length, e + before.length))
  return value.slice(0, s) + before + value.slice(s, e) + after + value.slice(e)
}

/** The formatting toolbar: name, icon, and what `surround` wraps the selection in. */
const FORMAT_BUTTONS = [
  ['Bold', BoldIcon, '**', '**'],
  ['Italic', ItalicIcon, '_', '_'],
  ['Quote', QuoteIcon, '> ', ''],
  ['Code', CodeIcon, '`', '`'],
  ['Link', LinkIcon, '[', '](url)'],
] as const

interface RawUser {
  id: string
  login: string
  name: string | null
  avatarUrl: string
}
interface RawLabel {
  id: string
  name: string
  color: string
}
interface RawIssueType {
  id: string
  name: string
  color: string
  isEnabled: boolean
}
interface RawSearchIssue {
  id: string
  number: number
  title: string
  repository: { nameWithOwner: string }
}

/** The repository-scoped pickers' search: assignees, labels or issue types. */
export async function fetchRepoOptions(
  dataType: string,
  owner: string,
  name: string,
  q: string,
): Promise<FieldOption[]> {
  if (dataType === 'RGP_ASSIGNEES') {
    const res = await request<{ repository: { assignableUsers: { nodes: RawUser[] } } }>(
      REPO_ASSIGNEES,
      { owner, name, q },
    )
    return res.repository.assignableUsers.nodes.map((u) => ({
      id: u.id,
      name: u.name ?? u.login,
      login: u.login,
      avatarUrl: u.avatarUrl,
    }))
  }
  if (dataType === 'RGP_LABELS') {
    const res = await request<{ repository: { labels: { nodes: RawLabel[] } } }>(REPO_LABELS, {
      owner,
      name,
      q,
    })
    return res.repository.labels.nodes.map((l) => ({ id: l.id, name: l.name, color: l.color }))
  }
  const res = await request<{ repository: { issueTypes: { nodes: RawIssueType[] } } }>(
    REPO_ISSUE_TYPES,
    { owner, name },
  )
  return res.repository.issueTypes.nodes
    .filter((t) => t.isEnabled)
    .map((t) => ({ id: t.id, name: t.name, color: t.color }))
    .sort((a, b) => a.name.localeCompare(b.name))
}

/** What every repository-scoped picker says once the selection spans more than one
 *  repository: a person, label or type exists in one repository, not in several. */
export function RepoScopeWarning({ name, repos }: { name: string; repos: number }): ReactNode {
  return (
    <p className="rgp-step-note">
      To change {name}, select items from one repository. These come from {repos} repositories.
    </p>
  )
}

/**
 * One field's value picker. Options / typed / line / multiline / user / label
 * / issue-type / issue-search — the palette's `field` step mounts this
 * directly, and Task 5's chip row mounts the same component beneath a clicked
 * chip. Neither caller needs to know which editor kind is inside.
 */
export function FieldEditor(props: FieldEditorProps): ReactNode {
  const { field, items, initial, onCommit, onCancel, bar, pending } = props
  const [query, setQuery] = useState('')
  const [draft, setDraft] = useState(initial?.display ?? '')
  const [mode, setMode] = useState<'add' | 'remove'>(initial?.mode ?? 'add')
  // The highlighted row of the repository or issue search: the arrows move it, Enter picks it.
  const [cursor, setCursor] = useState(0)
  const listId = useId()
  const bodyRef = useRef<HTMLTextAreaElement>(null)

  const editor = editorOf(field)
  const isParent = field.dataType === 'RGP_PARENT'
  const showMode = isMulti(field.dataType) || isParent
  const resolvedMode = showMode ? mode : undefined

  const repos = distinctRepos(items)
  const repoWarning = REPO_SCOPED.includes(editor) && repos.length > 1
  const [owner, repoName] = repos.length === 1 ? repos[0].repo.split('/') : ['', '']
  const isRepoSearch = editor === 'user' || editor === 'label' || editor === 'issueType'

  const deferred = useDeferredValue(query)

  // The search box keeps focus, so an arrow key can move the highlight past the list's visible
  // area. Only a keyboard move scrolls: a hover moves the highlight under a resting pointer, and
  // scrolling then would make the rows jump.
  const keyMoved = useRef(false)
  useLayoutEffect(() => {
    if (!keyMoved.current) return
    keyMoved.current = false
    document
      .getElementById(listId)
      ?.querySelector<HTMLElement>('[aria-selected="true"]')
      ?.scrollIntoView?.({ block: 'nearest' })
  }, [cursor, listId])

  const { data: repoOptions, isPending: repoPending } = useQuery({
    queryKey: ['repoOptions', field.dataType, owner, repoName, deferred],
    queryFn: () => fetchRepoOptions(field.dataType, owner, repoName, deferred),
    enabled: isRepoSearch && repos.length === 1,
  })

  // The related issue lives beside the selection: its repository, or failing that its owner
  // (`user:` matches an organisation too). Across owners there is no one place to look.
  const owners = [...new Set(repos.map((r) => r.repo.split('/')[0]))]
  const issueScope =
    repos.length === 1 ? `repo:${repos[0].repo} ` : owners.length === 1 ? `user:${owners[0]} ` : ''

  const { data: issueData, isPending: issuePending } = useQuery({
    queryKey: ['issueSearch', issueScope, deferred],
    queryFn: () =>
      request<{ search: { nodes: RawSearchIssue[] } }>(SEARCH_ISSUES, {
        q: `${issueScope}${deferred} is:issue in:title`,
      }),
    enabled: editor === 'issue' && owners.length <= 1 && deferred.trim() !== '',
  })

  if (repoWarning) {
    return <RepoScopeWarning name={field.name} repos={repos.length} />
  }
  if (editor === 'issue' && owners.length > 1) {
    return (
      <p className="rgp-step-note">
        To change {field.name}, select items from one owner. These come from {owners.length} owners.
      </p>
    )
  }

  function commitOption(o: FieldOption) {
    onCommit(chipOfOption(field, o, resolvedMode))
  }

  /** The search box keeps focus while the list is driven from it: arrows move the row, Enter
   *  commits it. */
  function listKeys(count: number, pick: (i: number) => void) {
    return (e: KeyboardEvent<HTMLInputElement>) => {
      // The key that confirms an IME candidate belongs to the composition.
      if (e.nativeEvent.isComposing) return
      const at = Math.min(cursor, count - 1)
      if (e.key === 'Enter') {
        e.preventDefault()
        // The rows follow the deferred query, which lags the box for a render: Enter then would
        // commit a row of the previous query.
        if (count > 0 && query === deferred) pick(at)
      } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault()
        const next = Math.max(0, Math.min(count - 1, at + (e.key === 'ArrowDown' ? 1 : -1)))
        // Mark a move that renders (the effect on `cursor` consumes the mark).
        keyMoved.current = next !== cursor
        setCursor(next)
      }
    }
  }

  const ok = parseValue(field, draft)

  function renderOptions(): ReactNode {
    const matches = filterOptions(field.options, bar?.query ?? query)
    return (
      <OptionList bare={!bar} label={field.name}>
        {matches.map((o, i) => (
          <PaletteRow
            key={o.id}
            id={o.id}
            index={i}
            active={bar?.active}
            setActive={bar?.setActive}
            icon={
              <span
                className="rgp-palette-dot"
                style={{ '--rgp-dot': optionSwatch(o.color) } as CSSProperties}
              />
            }
            label={o.name}
            hint={o.startDate ? `Starts ${o.startDate} · ${o.duration} days` : undefined}
            onSelect={() => commitOption(o)}
          />
        ))}
      </OptionList>
    )
  }

  // Shared by 'line' (RGP_TITLE) and 'typed' (TEXT/NUMBER/DATE project
  // fields) — the only difference between them is the input's HTML `type`.
  function renderLine(): ReactNode {
    return (
      <>
        <FormControl className="rgp-step-field">
          <FormControl.Label>{field.name}</FormControl.Label>
          <TextInput
            block
            autoFocus
            type={
              field.dataType === 'NUMBER' ? 'number' : field.dataType === 'DATE' ? 'date' : 'text'
            }
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && ok) onCommit(chipOfValue(field, draft.trim()))
            }}
          />
        </FormControl>
        <StepFoot onCancel={onCancel}>
          <Button
            size="small"
            variant="primary"
            disabled={!ok}
            onClick={() => onCommit(chipOfValue(field, draft.trim()))}
          >
            Add
          </Button>
        </StepFoot>
      </>
    )
  }

  function wrap(before: string, after = before) {
    const el = bodyRef.current
    if (!el) return
    setDraft(surround(el, before, after))
  }

  function renderMultiline(): ReactNode {
    return (
      <>
        <div className="rgp-md-toolbar" role="group" aria-label="Formatting">
          {FORMAT_BUTTONS.map(([name, icon, before, after]) => (
            <IconButton
              key={name}
              icon={icon}
              aria-label={name}
              variant="invisible"
              size="small"
              onClick={() => wrap(before, after)}
            />
          ))}
        </div>
        <FormControl className="rgp-step-field">
          <FormControl.Label>{field.name}</FormControl.Label>
          <Textarea
            block
            ref={bodyRef}
            rows={6}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
          />
        </FormControl>
        <StepFoot onCancel={onCancel}>
          <Button
            size="small"
            variant="primary"
            disabled={draft.trim() === ''}
            onClick={() => onCommit(chipOfValue(field, draft))}
          >
            Add
          </Button>
        </StepFoot>
      </>
    )
  }

  /** The picker's search box: a combobox over the list below it, which keeps its rows out of the
   *  Tab order and names the active one with `aria-activedescendant`. */
  function searchBox<T extends { id: string }>(
    name: string,
    placeholder: string,
    rows: T[],
    pick: (row: T) => void,
    at: number,
  ): ReactNode {
    return (
      <div className="rgp-target-search">
        <TextInput
          block
          autoFocus
          autoComplete="off"
          role="combobox"
          aria-expanded={rows.length > 0}
          aria-controls={rows.length > 0 ? listId : undefined}
          aria-activedescendant={rows[at] ? optionDomId(rows[at].id) : undefined}
          aria-label={name}
          placeholder={placeholder}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value)
            setCursor(0)
          }}
          onKeyDown={listKeys(rows.length, (i) => pick(rows[i]))}
        />
      </div>
    )
  }

  function renderRepoSearch(): ReactNode {
    if (repos.length === 0) {
      return pending ? (
        <p className="rgp-step-note">{LOADING_NOTE}</p>
      ) : (
        <p className="rgp-step-note">No repository in this selection.</p>
      )
    }
    // The field picker names a person by login, as main's did; Random assign keeps the display name.
    const options = (
      editor === 'issueType' ? filterOptions(repoOptions ?? [], query) : (repoOptions ?? [])
    ).map((o) => ({ ...o, name: o.login ?? o.name }))
    const at = Math.min(cursor, options.length - 1)
    return (
      <>
        {searchBox(
          `Search ${field.name}`,
          `Search ${field.name.toLowerCase()}…`,
          options,
          (o) => commitOption(o),
          at,
        )}
        {repoPending ? (
          <div className="rgp-palette-note">
            <Spinner size="small" />
          </div>
        ) : options.length === 0 ? (
          <div className="rgp-palette-note">
            No matches in {owner}/{repoName}
          </div>
        ) : (
          <OptionList bare id={listId} label={field.name}>
            {options.map((o, i) => (
              <PaletteRow
                key={o.id}
                id={o.id}
                index={i}
                active={at}
                setActive={setCursor}
                tabIndex={-1}
                icon={
                  editor === 'user' ? (
                    <Avatar src={o.avatarUrl ?? ''} size={16} alt="" />
                  ) : editor === 'label' && o.color ? null : (
                    <span
                      className="rgp-palette-dot"
                      style={{ '--rgp-dot': optionSwatch(o.color) } as CSSProperties}
                    />
                  )
                }
                label={
                  editor === 'label' && o.color ? (
                    <span style={{ ...hexSwatch(o.color), padding: '2px 8px', borderRadius: 999 }}>
                      {o.name}
                    </span>
                  ) : (
                    o.name
                  )
                }
                onSelect={() => commitOption(o)}
              />
            ))}
          </OptionList>
        )}
      </>
    )
  }

  function renderIssueSearch(): ReactNode {
    const excluded = new Set(items.map((i) => i.contentId))
    const results = (issueData?.search.nodes ?? []).filter((n) => !excluded.has(n.id))
    const commitIssue = (n: RawSearchIssue) =>
      onCommit({
        fieldId: field.id,
        fieldName: field.name,
        dataType: field.dataType,
        optionId: n.id,
        display: `#${n.number}`,
        mode: resolvedMode,
      })
    const at = Math.min(cursor, results.length - 1)
    return (
      <>
        {searchBox('Search issues', 'Search issues…', results, commitIssue, at)}
        {issuePending && deferred.trim() !== '' ? (
          <div className="rgp-palette-note">
            <Spinner size="small" />
          </div>
        ) : results.length === 0 ? (
          <div className="rgp-palette-note">
            {deferred.trim() === '' ? 'Type to search issues' : 'No matching issues'}
          </div>
        ) : (
          <OptionList bare id={listId} label={field.name}>
            {results.map((n, i) => (
              <PaletteRow
                key={n.id}
                id={n.id}
                index={i}
                active={at}
                setActive={setCursor}
                tabIndex={-1}
                label={`#${n.number} ${n.title}`}
                hint={n.repository.nameWithOwner}
                onSelect={() => commitIssue(n)}
              />
            ))}
          </OptionList>
        )}
      </>
    )
  }

  function body(): ReactNode {
    switch (editor) {
      case 'options':
        return renderOptions()
      case 'typed':
      case 'line':
        return renderLine()
      case 'multiline':
        return renderMultiline()
      case 'user':
      case 'label':
      case 'issueType':
        return renderRepoSearch()
      case 'issue':
        return renderIssueSearch()
      default:
        return null
    }
  }

  return (
    <>
      {showMode ? (
        <div className="rgp-target-toggle">
          <SegmentedControl
            aria-label={isParent ? 'Set or remove' : 'Add or remove'}
            size="small"
            onChange={(i) => setMode(i === 0 ? 'add' : 'remove')}
          >
            <SegmentedControl.Button selected={mode === 'add'}>
              {isParent ? 'Set' : 'Add'}
            </SegmentedControl.Button>
            <SegmentedControl.Button selected={mode === 'remove'}>Remove</SegmentedControl.Button>
          </SegmentedControl>
        </div>
      ) : null}
      {body()}
    </>
  )
}
