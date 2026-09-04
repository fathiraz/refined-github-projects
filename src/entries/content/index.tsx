import '@/lib/customelements-polyfill'
import { BaseStyles } from '@primer/react'
import { ThemeProvider } from '@primer/react/next'
import { QueryClientProvider } from '@tanstack/react-query'
import { createRoot } from 'react-dom/client'
import { defineContentScript } from 'wxt/utils/define-content-script'
import { MARK, itemIdOf, projectRows } from '@/lib/project-table-dom'
import { queryClient } from '@/lib/query-client'
import { QueueToast } from '@/ui/queue-toast'
import { RowCheckbox } from '@/ui/row-checkbox'
import { SelectionBar } from '@/ui/selection-bar'
import './style.css'

/**
 * Verified against a live project table (ego-browser, users/fathiraz/projects/1):
 * the Title cell is `[role="rowheader"]`, a sibling of the `[role="gridcell"]`
 * drag-handle cell — not `gridcells[1]` as originally hypothesised. Its first
 * `div` child is the title's own flex wrapper; prepending there puts the
 * checkbox left of the issue-state icon and title text without touching any
 * of the table's virtualised column-width CSS variables.
 */
function mountPoint(row: HTMLElement): HTMLElement | null {
  return row.querySelector<HTMLElement>('[role="rowheader"] > div')
}

function mountRows(): void {
  for (const row of projectRows()) {
    const id = itemIdOf(row)
    const host = mountPoint(row)
    // GitHub's own React can wipe our slot while re-rendering the title cell
    // without touching `row` itself, so the mount guard checks the slot's
    // actual presence rather than a mark on the (untouched) row.
    if (!id || !host || host.querySelector(':scope > .rgp-slot')) continue

    row.setAttribute(MARK, id)
    const slot = document.createElement('span')
    slot.className = 'rgp-slot'
    host.prepend(slot)
    createRoot(slot).render(<RowCheckbox itemId={id} />)
  }
}

export default defineContentScript({
  matches: ['https://github.com/users/*/projects/*', 'https://github.com/orgs/*/projects/*'],
  main() {
    mountRows()
    let scheduled = false
    new MutationObserver(() => {
      if (scheduled) return
      scheduled = true
      requestAnimationFrame(() => {
        scheduled = false
        mountRows()
      })
    }).observe(document.body, { childList: true, subtree: true })

    const host = document.createElement('div')
    document.body.append(host)
    createRoot(host).render(
      <QueryClientProvider client={queryClient}>
        <ThemeProvider colorMode="auto">
          <BaseStyles>
            <SelectionBar />
            <QueueToast />
          </BaseStyles>
        </ThemeProvider>
      </QueryClientProvider>,
    )
  },
})
