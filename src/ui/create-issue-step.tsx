import { ActionList, ActionMenu, Button, Checkbox, FormControl, Textarea, TextInput } from '@primer/react'
import {
  BoldIcon,
  CodeIcon,
  ItalicIcon,
  LinkIcon,
  PlusIcon,
  QuoteIcon,
} from '@primer/octicons-react'
import { type ReactNode, useRef, useState } from 'react'
import { type Chip, filterFields } from '@/lib/command-bar'
import { createIssueTasks, type IssueDraft } from '@/lib/create-issue-plan'
import { NATIVE_FIELDS, distinctRepos } from '@/lib/field-kinds'
import type { ProjectField, ProjectItem } from '@/lib/github'
import { enqueueWrites } from '@/lib/write-queue'
import { FieldEditor, surround } from '@/ui/field-editor'
import { type PaletteProps, goTo } from '@/ui/palette'
import { FieldChipRow } from '@/ui/field-chip-row'

// `createIssueTasks` only knows how to turn a chip into a generic
// `UPDATE_ITEM_FIELD` write, plus the two fields `createIssue` itself takes —
// so the "add field" picker offers exactly those: real project fields, and
// the two native fields `createIssue` accepts directly.
const ADDABLE_NATIVE: ProjectField[] = [NATIVE_FIELDS[3], NATIVE_FIELDS[4]]

export function CreateIssueBody(props: PaletteProps): ReactNode {
  const repos = distinctRepos(props.items)
  const [repoId, setRepoId] = useState(repos[0]?.id ?? '')
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [chips, setChips] = useState<Chip[]>([])
  const [more, setMore] = useState(false)
  const [addingField, setAddingField] = useState<ProjectField | null>(null)
  const bodyRef = useRef<HTMLTextAreaElement>(null)

  const repo = repos.find((r) => r.id === repoId)
  // Neither the issue nor its ProjectV2Item exist yet — a single fabricated
  // item scoped to the chosen repo is what lets the repo-scoped Assignees and
  // Labels editors resolve the right repo, same shape `distinctRepos` reads.
  const syntheticItems: ProjectItem[] = repo
    ? [{ itemId: '', number: 0, contentId: '', title: '', typename: 'Issue', repo: repo.repo, repoId: repo.id }]
    : []
  const addableFields = filterFields([...ADDABLE_NATIVE, ...props.fields], '', chips)

  function wrap(before: string, after = before) {
    const el = bodyRef.current
    if (!el) return
    setBody(surround(el, before, after))
  }

  function fire() {
    if (!props.projectId || !repo || title.trim() === '') return
    const assigneeIds = chips.filter((c) => c.dataType === 'RGP_ASSIGNEES').map((c) => c.optionId!)
    const labelIds = chips.filter((c) => c.dataType === 'RGP_LABELS').map((c) => c.optionId!)
    const fieldChips = chips.filter(
      (c) => c.dataType !== 'RGP_ASSIGNEES' && c.dataType !== 'RGP_LABELS',
    )
    const draft: IssueDraft = {
      repoId: repo.id,
      title: title.trim(),
      body,
      assigneeIds,
      labelIds,
      chips: fieldChips,
    }
    const started = enqueueWrites(createIssueTasks(draft, props.projectId), {
      title: 'Create issue',
      verb: 'Creating',
    })
    if (!started) {
      props.setBusy(true)
      return
    }
    if (more) {
      setTitle('')
      setBody('')
      setChips([])
    } else {
      props.close()
    }
  }

  return (
    <div
      onKeyDown={(e) => {
        if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) fire()
      }}
    >
      <div className="rgp-dup-head">
        <PlusIcon size={14} />
        {repo ? (
          <>
            <span>New issue in</span>
            <ActionMenu>
              <ActionMenu.Button size="small">{repo.repo}</ActionMenu.Button>
              <ActionMenu.Overlay>
                <ActionList selectionVariant="single">
                  {repos.map((r) => (
                    <ActionList.Item
                      key={r.id}
                      selected={r.id === repoId}
                      onSelect={() => setRepoId(r.id)}
                    >
                      {r.repo}
                    </ActionList.Item>
                  ))}
                </ActionList>
              </ActionMenu.Overlay>
            </ActionMenu>
          </>
        ) : (
          <span>No repository in this project yet — add an item first</span>
        )}
      </div>
      <FormControl>
        <FormControl.Label>Title</FormControl.Label>
        <TextInput
          block
          placeholder="ticket with dynamic fields"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
      </FormControl>
      <label className="rgp-palette-field">
        <span>Description</span>
        <div style={{ display: 'flex', gap: 2 }}>
          <Button variant="invisible" size="small" aria-label="Bold" onClick={() => wrap('**')}>
            <BoldIcon size={14} />
          </Button>
          <Button variant="invisible" size="small" aria-label="Italic" onClick={() => wrap('_')}>
            <ItalicIcon size={14} />
          </Button>
          <Button variant="invisible" size="small" aria-label="Quote" onClick={() => wrap('> ', '')}>
            <QuoteIcon size={14} />
          </Button>
          <Button variant="invisible" size="small" aria-label="Code" onClick={() => wrap('`')}>
            <CodeIcon size={14} />
          </Button>
          <Button variant="invisible" size="small" aria-label="Link" onClick={() => wrap('[', '](url)')}>
            <LinkIcon size={14} />
          </Button>
        </div>
        <Textarea
          ref={bodyRef}
          rows={6}
          placeholder="Describe work…"
          value={body}
          onChange={(e) => setBody(e.target.value)}
        />
      </label>
      <div className="rgp-dup-summary">Fields — applied after issue created</div>
      <FieldChipRow chips={chips} setChips={setChips} fields={props.fields} items={syntheticItems} />
      {addingField ? (
        <div className="rgp-chip-unfold">
          <FieldEditor
            field={addingField}
            items={syntheticItems}
            onCommit={(chip) => {
              setChips([...chips, chip])
              setAddingField(null)
            }}
            onCancel={() => setAddingField(null)}
          />
        </div>
      ) : (
        <ActionMenu>
          <ActionMenu.Anchor>
            <button type="button" className="rgp-dup-edit-body">
              + Add field
            </button>
          </ActionMenu.Anchor>
          <ActionMenu.Overlay>
            <ActionList>
              {addableFields.map((f) => (
                <ActionList.Item key={f.id} onSelect={() => setAddingField(f)}>
                  {f.name}
                </ActionList.Item>
              ))}
            </ActionList>
          </ActionMenu.Overlay>
        </ActionMenu>
      )}
      <div className="rgp-palette-foot">
        <FormControl>
          <Checkbox checked={more} onChange={(e) => setMore(e.target.checked)} />
          <FormControl.Label>Create more</FormControl.Label>
        </FormControl>
        <Button size="small" variant="invisible" onClick={() => goTo(props, { kind: 'root' })}>
          Cancel
        </Button>
        <Button
          size="small"
          variant="primary"
          disabled={!repo || title.trim() === ''}
          onClick={fire}
        >
          Create
        </Button>
      </div>
    </div>
  )
}
