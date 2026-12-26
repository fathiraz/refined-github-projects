import { expect, test, vi } from 'vitest'
import { installShortcuts, isTypingTarget } from '@/lib/keyboard'

test('typing targets are left alone', () => {
  document.body.innerHTML = `<input id="i"><textarea id="t"></textarea>
    <div id="c" contenteditable="true"></div><div id="d"></div>`
  for (const id of ['i', 't', 'c']) expect(isTypingTarget(document.getElementById(id))).toBe(true)
  expect(isTypingTarget(document.getElementById('d'))).toBe(false)
  expect(isTypingTarget(null)).toBe(false)
})

test('select-all and clear fire, and unhook cleanly', () => {
  const h = { selectAll: vi.fn(), clear: vi.fn() }
  const stop = installShortcuts(h)
  document.body.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'a', metaKey: true, bubbles: true }),
  )
  document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  expect(h.selectAll).toHaveBeenCalledTimes(1)
  expect(h.clear).toHaveBeenCalledTimes(1)
  stop()
  document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  expect(h.clear).toHaveBeenCalledTimes(1)
})

test('Escape is left to an open dialog, not spent clearing the selection', () => {
  document.body.innerHTML = '<div role="dialog"></div>'
  const h = { selectAll: vi.fn(), clear: vi.fn() }
  const stop = installShortcuts(h)
  document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  expect(h.clear).not.toHaveBeenCalled()
  stop()
})

test('an Escape the palette already spent going back or closing does not also clear the selection', () => {
  document.body.innerHTML = '<button id="b"></button>'
  const h = { selectAll: vi.fn(), clear: vi.fn() }
  const stop = installShortcuts(h)
  // The palette closed itself on this key before it bubbled here, so no dialog is left to see.
  const e = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
  e.preventDefault()
  document.getElementById('b')!.dispatchEvent(e)
  expect(h.clear).not.toHaveBeenCalled()
  stop()
})

test('cmd+shift+A is random assign’s chord, not select-all', () => {
  const h = { selectAll: vi.fn(), clear: vi.fn() }
  const stop = installShortcuts(h)
  for (const mod of [{ metaKey: true }, { ctrlKey: true }])
    document.body.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'A', shiftKey: true, ...mod, bubbles: true }),
    )
  expect(h.selectAll).not.toHaveBeenCalled()
  stop()
})

test("cmd+A inside a text field stays GitHub's", () => {
  document.body.innerHTML = '<input id="i">'
  const h = { selectAll: vi.fn(), clear: vi.fn() }
  const stop = installShortcuts(h)
  document
    .getElementById('i')!
    .dispatchEvent(new KeyboardEvent('keydown', { key: 'a', metaKey: true, bubbles: true }))
  expect(h.selectAll).not.toHaveBeenCalled()
  stop()
})

test('selects, ARIA textboxes, comboboxes and searchboxes, and anything inside them, are typing targets', () => {
  document.body.innerHTML = `<select id="s"></select>
    <div role="textbox"><span id="tb"></span></div>
    <div role="combobox"><button id="cb"></button></div>
    <div role="searchbox"><b id="sb"></b></div>
    <div role="listbox"><i id="lb"></i></div><button id="b"></button>`
  for (const id of ['s', 'tb', 'cb', 'sb'])
    expect(isTypingTarget(document.getElementById(id))).toBe(true)
  for (const id of ['lb', 'b']) expect(isTypingTarget(document.getElementById(id))).toBe(false)
})

test('an ARIA role list that names a text role counts, and a listbox alone does not', () => {
  document.body.innerHTML = `<div role="combobox listbox"><span id="a"></span></div>
    <div role="listbox"><span id="b"></span></div>`
  expect(isTypingTarget(document.getElementById('a'))).toBe(true)
  expect(isTypingTarget(document.getElementById('b'))).toBe(false)
})
