import { act, createElement } from 'react'
import { expect, it, vi } from 'vitest'
import content from '@/entries/content'

// The panels draw nothing here: this test is about the wrapper around them, and the real ones pull
// in Primer components whose stylesheets vitest cannot load.
vi.mock('@primer/react', async () => (await import('./primer-stub')).primerStub)
// `@primer/react/next` loads stylesheets vitest cannot, so only its ThemeProvider is rebuilt, from
// the library's own wrapper component: a `data-color-mode` div unless `contextOnly` is set.
vi.mock('@primer/react/next', async () => {
  const { ThemeProviderBase } =
    // @ts-expect-error the library ships no types for its internals
    await import('../node_modules/@primer/react/dist/internal/components/ThemeProviderBase.js')
  const value = { colorMode: 'auto', colorScheme: 'light', dayScheme: 'light', nightScheme: 'dark' }
  return {
    ThemeProvider: (props: { contextOnly?: boolean; children?: unknown }) =>
      createElement(ThemeProviderBase as never, {
        contextOnly: props.contextOnly,
        value,
        children: props.children,
      }),
  }
})
vi.mock('@/ui/selection-bar', () => ({ SelectionBar: () => null }))
vi.mock('@/ui/create-issue-fields', () => ({ CreateIssueFields: () => null }))
vi.mock('@/ui/queue-toast', () => ({ QueueToast: () => null }))
vi.mock('@/ui/row-hovercard', () => ({ RowHovercard: () => null }))
vi.mock('@/ui/sprint-step', () => ({ syncSprintButton: () => {} }))

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

// GitHub's own page carries the `data-color-mode` variables. A ThemeProvider wrapper of ours would
// redeclare them from the OS's `prefers-color-scheme`, which can disagree with GitHub's theme.
it("renders under the page's own colour mode: no ThemeProvider wrapper of ours", async () => {
  await act(async () => {
    content.main({} as never)
  })
  expect(document.querySelector('[data-color-mode]')).toBeNull()
})
