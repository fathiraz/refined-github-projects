import '@/lib/customelements-polyfill'
import { BaseStyles, registerPortalRoot } from '@primer/react'
import { ThemeProvider } from '@primer/react/next'
import { QueryClientProvider } from '@tanstack/react-query'
import { createRoot } from 'react-dom/client'
import { defineContentScript } from 'wxt/utils/define-content-script'
import { loadedIds, mountRows } from '@/entries/content/mount-rows'
import { installShortcuts } from '@/lib/keyboard'
import { queryClient } from '@/lib/query-client'
import { selection } from '@/lib/selection-store'
import { ROOT_OPTIONS } from '@/lib/slots'
import { CreateIssueFields } from '@/ui/create-issue-fields'
import { QueueToast } from '@/ui/queue-toast'
import { RowHovercard } from '@/ui/row-hovercard'
import { SelectionBar } from '@/ui/selection-bar'
import { syncSprintButton } from '@/ui/sprint-step'
import './style.css'

export default defineContentScript({
  matches: ['https://github.com/users/*/projects/*', 'https://github.com/orgs/*/projects/*'],
  main() {
    mountRows()
    syncSprintButton()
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
        syncSprintButton()
      })
    }).observe(document.body, {
      childList: true,
      subtree: true,
      // A reused row changes its link in place instead of being replaced.
      attributes: true,
      attributeFilter: ['href'],
    })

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
    createRoot(host, ROOT_OPTIONS).render(
      <QueryClientProvider client={queryClient}>
        {/* contextOnly: no wrapper of ours, so GitHub's own `data-color-mode` variables apply. */}
        <ThemeProvider contextOnly>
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
