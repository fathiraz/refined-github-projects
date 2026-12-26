import { beforeEach } from 'vitest'
import { fakeBrowser } from 'wxt/testing/fake-browser'

// WxtVitest already stubs the `browser`/`chrome` globals and aliases
// `wxt/browser`; this only clears in-memory state between tests.
beforeEach(() => {
  fakeBrowser.reset()
})
