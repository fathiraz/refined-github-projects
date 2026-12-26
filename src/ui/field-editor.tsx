import { Avatar, Button, Flash, SegmentedControl, Spinner, TextInput, Textarea } from '@primer/react'
import {
  BoldIcon,
  CodeIcon,
  ItalicIcon,
  LinkIcon,
  QuoteIcon,
} from '@primer/octicons-react'
import { useQuery } from '@tanstack/react-query'
import { type CSSProperties, type ReactNode, useDeferredValue, useRef, useState } from 'react'
import {
  type Chip,
  PALETTE_ID,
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
    <Flash variant="warning">
      {name} is per repository. This selection spans {repos} repositories — narrow it to one.
    </Flash>
  )
}

/**
 * One field's value picker. Options / typed / line / multiline / user / label
 * / issue-type / issue-search — the palette's `field` step mounts this
 * directly, and Task 5's chip row mounts the same component beneath a clicked
 * chip. Neither caller needs to know which editor kind is inside.
 */
export function FieldEditor(props: FieldEditorProps): ReactNode {
  const { field, items, initial, onCommit, onCancel, bar } = props
  const [query, setQuery] = useState('')
  const [draft, setDraft] = useState(initial?.display ?? '')
  const [mode, setMode] = useState<'add' | 'remove'>(initial?.mode ?? 'add')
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
      <Flash variant="warning">
        {field.name} searches one owner's issues. This selection spans {owners.length} owners —
        narrow it to one.
      </Flash>
    )
  }

  function commitOption(o: FieldOption) {
    onCommit(chipOfOption(field, o, resolvedMode))
  }

  const ok = parseValue(field, draft)

  function renderOptions(): ReactNode {
    const matches = filterOptions(field.options, bar?.query ?? query)
    return (
      <div
        id={bar ? PALETTE_ID : undefined}
        className="rgp-palette-list"
        role="listbox"
        aria-label={field.name}
      >
        {matches.map((o, i) => (
          <button
            key={o.id}
            type="button"
            role="option"
            id={optionDomId(o.id)}
            aria-selected={i === bar?.active}
            className="rgp-palette-row"
            onMouseDown={(e) => e.preventDefault()}
            onMouseEnter={() => bar?.setActive(i)}
            onClick={() => commitOption(o)}
          >
            <span
              className="rgp-palette-dot"
              style={{ '--rgp-dot': optionSwatch(o.color) } as CSSProperties}
            />
            <span className="rgp-palette-text">
              <span className="rgp-palette-label">{o.name}</span>
              {o.startDate ? (
                <span className="rgp-palette-hint">
                  Starts {o.startDate} · {o.duration} days
                </span>
              ) : null}
            </span>
          </button>
        ))}
      </div>
    )
  }

  // Shared by 'line' (RGP_TITLE) and 'typed' (TEXT/NUMBER/DATE project
  // fields) — the only difference between them is the input's HTML `type`.
  function renderLine(): ReactNode {
    return (
      <>
        <label className="rgp-palette-field">
          <span>{field.name}</span>
          <TextInput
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
        </label>
        <div className="rgp-palette-foot">
          <Button size="small" variant="invisible" onClick={onCancel}>
            Cancel
          </Button>
          <Button
            size="small"
            variant="primary"
            disabled={!ok}
            onClick={() => onCommit(chipOfValue(field, draft.trim()))}
          >
            Apply
          </Button>
        </div>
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
        <label className="rgp-palette-field">
          <span>{field.name}</span>
          <div style={{ display: 'flex', gap: 2 }}>
            <Button variant="invisible" size="small" aria-label="Bold" onClick={() => wrap('**')}>
              <BoldIcon size={14} />
            </Button>
            <Button variant="invisible" size="small" aria-label="Italic" onClick={() => wrap('_')}>
              <ItalicIcon size={14} />
            </Button>
            <Button
              variant="invisible"
              size="small"
              aria-label="Quote"
              onClick={() => wrap('> ', '')}
            >
              <QuoteIcon size={14} />
            </Button>
            <Button variant="invisible" size="small" aria-label="Code" onClick={() => wrap('`')}>
              <CodeIcon size={14} />
            </Button>
            <Button
              variant="invisible"
              size="small"
              aria-label="Link"
              onClick={() => wrap('[', '](url)')}
            >
              <LinkIcon size={14} />
            </Button>
          </div>
          <Textarea ref={bodyRef} rows={6} value={draft} onChange={(e) => setDraft(e.target.value)} />
        </label>
        <div className="rgp-palette-foot">
          <Button size="small" variant="invisible" onClick={onCancel}>
            Cancel
          </Button>
          <Button
            size="small"
            variant="primary"
            disabled={draft.trim() === ''}
            onClick={() => onCommit(chipOfValue(field, draft))}
          >
            Apply
          </Button>
        </div>
      </>
    )
  }

  function renderRepoSearch(): ReactNode {
    if (repos.length === 0) {
      return <Flash variant="warning">No repository in this selection.</Flash>
    }
    // The field picker names a person by login, as main's did; Random assign keeps the display name.
    const options = (
      editor === 'issueType' ? filterOptions(repoOptions ?? [], query) : (repoOptions ?? [])
    ).map((o) => ({ ...o, name: o.login ?? o.name }))
    return (
      <>
        <div className="rgp-target-search">
          <TextInput
            block
            autoFocus
            aria-label={`Search ${field.name}`}
            placeholder={`Search ${field.name.toLowerCase()}…`}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <div className="rgp-palette-list" role="listbox" aria-label={field.name}>
          {repoPending ? (
            <div style={{ padding: 16, textAlign: 'center', color: 'var(--fgColor-muted)' }}>
              <Spinner size="small" />
            </div>
          ) : options.length === 0 ? (
            <div style={{ padding: 16, textAlign: 'center', color: 'var(--fgColor-muted)' }}>
              No matches in {owner}/{repoName}
            </div>
          ) : (
            options.map((o) => (
              <button
                key={o.id}
                type="button"
                role="option"
                className="rgp-palette-row"
                onClick={() => commitOption(o)}
              >
                {editor === 'user' ? (
                  <>
                    <Avatar src={o.avatarUrl ?? ''} size={16} alt="" />
                    <span className="rgp-palette-label">{o.name}</span>
                  </>
                ) : editor === 'label' && o.color ? (
                  <span style={{ ...hexSwatch(o.color), padding: '2px 8px', borderRadius: 999 }}>
                    {o.name}
                  </span>
                ) : (
                  <>
                    <span
                      className="rgp-palette-dot"
                      style={{ '--rgp-dot': optionSwatch(o.color) } as CSSProperties}
                    />
                    <span className="rgp-palette-label">{o.name}</span>
                  </>
                )}
              </button>
            ))
          )}
        </div>
      </>
    )
  }

  function renderIssueSearch(): ReactNode {
    const excluded = new Set(items.map((i) => i.contentId))
    const results = (issueData?.search.nodes ?? []).filter((n) => !excluded.has(n.id))
    return (
      <>
        <div className="rgp-target-search">
          <TextInput
            block
            autoFocus
            placeholder="Search issues…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <div className="rgp-palette-list" role="listbox" aria-label={field.name}>
          {issuePending && deferred.trim() !== '' ? (
            <div style={{ padding: 16, textAlign: 'center', color: 'var(--fgColor-muted)' }}>
              <Spinner size="small" />
            </div>
          ) : results.length === 0 ? (
            <div style={{ padding: 16, textAlign: 'center', color: 'var(--fgColor-muted)' }}>
              {deferred.trim() === '' ? 'Type to search issues' : 'No matching issues'}
            </div>
          ) : (
            results.map((n) => (
              <button
                key={n.id}
                type="button"
                role="option"
                className="rgp-palette-row"
                onClick={() =>
                  onCommit({
                    fieldId: field.id,
                    fieldName: field.name,
                    dataType: field.dataType,
                    optionId: n.id,
                    display: `#${n.number}`,
                    mode: resolvedMode,
                  })
                }
              >
                <span className="rgp-palette-text">
                  <span className="rgp-palette-label">
                    #{n.number} {n.title}
                  </span>
                  <span className="rgp-palette-hint">{n.repository.nameWithOwner}</span>
                </span>
              </button>
            ))
          )}
        </div>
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
            aria-label="Direction"
            size="small"
            onChange={(i) => setMode(i === 0 ? 'add' : 'remove')}
          >
            <SegmentedControl.Button selected={mode === 'add'}>
              {isParent ? 'Set' : 'Add'}
            </SegmentedControl.Button>
            <SegmentedControl.Button selected={mode === 'remove'}>
              {isParent ? 'Detach' : 'Remove'}
            </SegmentedControl.Button>
          </SegmentedControl>
        </div>
      ) : null}
      {body()}
    </>
  )
}
