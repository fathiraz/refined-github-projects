import { ActionList, ActionMenu, Button } from '@primer/react'
import { useLiveQuery } from '@tanstack/react-db'
import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { fieldCollection, persistFields } from '@/lib/field-cache'
import { fetchProjectFields, type ProjectField } from '@/lib/github'
import {
  contextFromUrl,
  groupHeaderRows,
  groupItemIds,
  groupLabel,
  itemIdOf,
  projectRows,
} from '@/lib/project-table-dom'
import { scopeSummary } from '@/lib/selection-scope'
import { selection, useSelection } from '@/lib/selection-store'
import { enqueueWrites } from '@/lib/write-queue'

interface Chip {
  field: ProjectField
  optionId: string
  optionName: string
}

export function SelectionBar() {
  const selected = useSelection()
  const [chips, setChips] = useState<Chip[]>([])
  const ctx = contextFromUrl(location.href)

  const { data } = useQuery({
    queryKey: ['fields', ctx?.login, ctx?.number],
    enabled: ctx !== null,
    queryFn: async () => {
      const res = await fetchProjectFields(ctx!.login, ctx!.number, ctx!.isOrg)
      await persistFields(res.fields)
      return res
    },
  })

  const { data: cached } = useLiveQuery((q) => q.from({ f: fieldCollection }))
  const fields: ProjectField[] = data?.fields ?? cached ?? []

  if (selected.size === 0) return null

  function apply() {
    if (!data) return
    enqueueWrites(
      [...selected].flatMap((issueNumber) => {
        const itemId = data.itemIds.get(Number(issueNumber))
        if (!itemId) return []
        return chips.map((c) => ({
          projectId: data.projectId,
          itemId,
          fieldId: c.field.id,
          value: { singleSelectOptionId: c.optionId },
        }))
      }),
    )
    setChips([])
    selection.clear()
  }

  const writes = selected.size * chips.length

  const groups = groupHeaderRows().map((h) => ({ label: groupLabel(h), ids: groupItemIds(h) }))
  const loadedIds = projectRows()
    .map(itemIdOf)
    .filter((id): id is string => id !== null)
  const projectIds = data ? [...data.itemIds.keys()].map(String) : []
  const { scope, escalate } = scopeSummary({ selected, groups, loadedIds, projectIds })

  return (
    <div className="rgp-bar">
      <div className="rgp-bar-row">
        <span>{selected.size} selected</span>

        {chips.map((c) => (
          <Button
            key={c.field.id}
            size="small"
            onClick={() => setChips(chips.filter((x) => x.field.id !== c.field.id))}
          >
            {c.field.name}: {c.optionName} ✕
          </Button>
        ))}

        <ActionMenu>
          <ActionMenu.Button size="small">Add field</ActionMenu.Button>
          <ActionMenu.Overlay>
            <ActionList>
              {fields
                .filter((f) => f.options.length > 0 && !chips.some((c) => c.field.id === f.id))
                .map((f) => (
                  <ActionList.Group key={f.id} title={f.name}>
                    {f.options.map((o) => (
                      <ActionList.Item
                        key={o.id}
                        onSelect={() =>
                          setChips([...chips, { field: f, optionId: o.id, optionName: o.name }])
                        }
                      >
                        {o.name}
                      </ActionList.Item>
                    ))}
                  </ActionList.Group>
                ))}
            </ActionList>
          </ActionMenu.Overlay>
        </ActionMenu>

        <Button variant="primary" size="small" disabled={writes === 0} onClick={apply}>
          Apply · {writes} writes
        </Button>
        <Button size="small" onClick={() => selection.clear()}>
          Cancel
        </Button>
      </div>

      {scope || escalate ? (
        <div className="rgp-bar-row">
          {scope ? <span className="rgp-bar-scope">{scope}</span> : null}
          {escalate ? (
            <Button variant="invisible" size="small" onClick={() => selection.setMany(escalate, true)}>
              Select all {escalate.length} in this project
            </Button>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}
