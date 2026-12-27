import { expect, test } from 'vitest'
import { fakeBrowser } from 'wxt/testing/fake-browser'

test('dom and extension globals are registered', () => {
  document.body.innerHTML = '<div id="x">ok</div>'
  expect(document.getElementById('x')?.textContent).toBe('ok')
  expect(typeof fakeBrowser.storage.local.get).toBe('function')
})
