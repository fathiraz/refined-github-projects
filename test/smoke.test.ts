import { expect, test } from 'bun:test'

test('dom and extension globals are registered', () => {
  document.body.innerHTML = '<div id="x">ok</div>'
  expect(document.getElementById('x')?.textContent).toBe('ok')
  expect(typeof browser.storage.local.get).toBe('function')
})
