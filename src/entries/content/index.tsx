import '@/lib/customelements-polyfill'
import { BaseStyles, registerPortalRoot } from '@primer/react'
import { ThemeProvider } from '@primer/react/next'
import { QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { defineContentScript } from 'wxt/utils/define-content-script'
import { installShortcuts } from '@/lib/keyboard'
import {
  groupHeaderRows,
  groupItemIds,
  groupLabel,
  headerGutterCell,
  itemIdOf,
  projectRows,
  rowGutterCell,
  widenGutter,
} from '@/lib/project-table-dom'
import { queryClient } from '@/lib/query-client'
import { selection } from '@/lib/selection-store'
import { CreateIssueFields } from '@/ui/create-issue-fields'
import { QueueToast } from '@/ui/queue-toast'
import { RowHovercard } from '@/ui/row-hovercard'
import { SelectionBar } from '@/ui/selection-bar'
import { TriCheckbox } from '@/ui/tri-checkbox'
import './style.css'

function loadedIds(): string[] {
  return projectRows()
    .map(itemIdOf)
    .filter((id): id is string => id !== null)
}

// GitHub's own React can wipe our slot while re-rendering a cell without
// touching the host element itself, so the mount guard checks the slot's
// actual presence rather than a mark on the (untouched) host. `insert`
// decides where inside `host` the slot lands — rows and the header just
// append, groups need it beside the expand button.
function mountSlot(host: Element, node: ReactNode, insert: (slot: HTMLElement) => void): void {
  if (host.querySelector(':scope > .rgp-slot')) return
  const slot = document.createElement('span')
  slot.className = 'rgp-slot'
  slot.setAttribute('draggable', 'false')
  slot.addEventListener('pointerdown', (e) => e.stopPropagation())
  insert(slot)
  createRoot(slot).render(node)
}

function mountRows(): void {
  widenGutter()

  for (const row of projectRows()) {
    const id = itemIdOf(row)
    const cell = rowGutterCell(row)
    if (id && cell) {
      cell.classList.add('rgp-gutter')
      mountSlot(cell, <TriCheckbox ids={[id]} label="item" />, (slot) => {
        slot.classList.add('rgp-slot-gutter')
        cell.append(slot)
      })
    }
  }

  for (const header of groupHeaderRows()) {
    const host = header.querySelector<HTMLElement>('[role="cell"], [role="rowheader"]')
    if (!host) continue
    mountSlot(
      host,
      <TriCheckbox ids={groupItemIds(header)} label={groupLabel(header) ?? 'group'} />,
      (slot) => {
        slot.classList.add('rgp-slot-group')
        const expand = host.querySelector('button')
        if (expand) expand.after(slot)
        else host.prepend(slot)
      },
    )
  }

  const headCell = headerGutterCell()
  if (headCell) {
    headCell.classList.add('rgp-gutter')
    mountSlot(headCell, <TriCheckbox ids={loadedIds()} label="all loaded items" />, (slot) => {
      slot.classList.add('rgp-slot-gutter')
      headCell.append(slot)
    })
  }
}

export default defineContentScript({
  matches: ['https://github.com/users/*/projects/*', 'https://github.com/orgs/*/projects/*'],
  main() {
    mountRows()
    installShortcuts({
      selectAll: () => selection.setMany(loadedIds(), true),
      clear: () => selection.clear(),
    })
    let scheduled = false
    new MutationObserver(() => {
      if (scheduled) return
      scheduled = true
      requestAnimationFrame(() => {
        scheduled = false
        mountRows()
      })
    }).observe(document.body, { childList: true, subtree: true })

    // Primer's <ActionMenu>/<Overlay> portal into `#__primerPortalRoot__` by
    // id — GitHub's own Primer-built page already owns that id, buried inside
    // its own stacking context, which sits under `.rgp-bar`'s z-index there.
    // Register our own root, a body-level sibling of `.rgp-bar`, before any
    // Primer overlay in this tree mounts, so ours is the one they find.
    const portalRoot = document.createElement('div')
    portalRoot.className = 'rgp-portal-root'
    document.body.append(portalRoot)
    registerPortalRoot(portalRoot)

    const host = document.createElement('div')
    document.body.append(host)
    createRoot(host).render(
      <QueryClientProvider client={queryClient}>
        <ThemeProvider colorMode="auto">
          <BaseStyles>
            <SelectionBar />
            <CreateIssueFields />
            <QueueToast />
            <RowHovercard />
          </BaseStyles>
        </ThemeProvider>
      </QueryClientProvider>,
    )
  },
})
