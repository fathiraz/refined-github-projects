import { expect, test, vi } from 'vitest'
import { installShortcuts, isTypingTarget } from '@/lib/keyboard'
import { palette } from '@/lib/palette-store'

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

const esc = (target: Element = document.body) => {
  const e = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
  target.dispatchEvent(e)
  return e
}

test("an Escape aimed inside our palette is the palette's: it never also clears the selection", () => {
  // The palette's own handler closed it on this key: the target is already detached.
  document.body.innerHTML = '<div class="rgp-palette" role="dialog"><button id="b"></button></div>'
  const button = document.getElementById('b')!
  const h = { selectAll: vi.fn(), clear: vi.fn() }
  const stop = installShortcuts(h)
  button.addEventListener('keydown', () => document.querySelector('.rgp-palette')!.remove())
  esc(button)
  expect(h.clear).not.toHaveBeenCalled()
  stop()
})

test('a GitHub widget that prevents Escape does not stop the selection from clearing', () => {
  document.body.innerHTML = '<button id="b"></button>'
  const h = { selectAll: vi.fn(), clear: vi.fn() }
  const stop = installShortcuts(h)
  const button = document.getElementById('b')!
  button.addEventListener('keydown', (e) => e.preventDefault())
  esc(button)
  expect(h.clear).toHaveBeenCalledTimes(1)
  stop()
})

test('with our palette open and focus outside it, Escape steps back, then closes, then clears, one press at a time', () => {
  document.body.innerHTML = '<div class="rgp-palette" role="dialog"></div>'
  const h = { selectAll: vi.fn(), clear: vi.fn() }
  const stop = installShortcuts(h)
  palette.set({ kind: 'mark' })
  try {
    expect(esc().defaultPrevented).toBe(true)
    expect(palette.snapshot()).toEqual({ kind: 'root' })
    esc()
    expect(palette.snapshot()).toBeNull()
    expect(h.clear).not.toHaveBeenCalled()
    document.body.innerHTML = ''
    esc()
    expect(h.clear).toHaveBeenCalledTimes(1)
  } finally {
    palette.set(null)
    stop()
  }
})

test('with the Deep duplicate dialog open, Escape from outside it moves nothing', () => {
  // Primer portals the dialog into our portal root, so it is not a foreign dialog; clearing the
  // selection would strand it with no item to show.
  document.body.innerHTML = '<div class="rgp-portal-root"><div role="dialog"></div></div>'
  const h = { selectAll: vi.fn(), clear: vi.fn() }
  const stop = installShortcuts(h)
  const step = { kind: 'duplicate' } as const
  palette.set(step as never)
  try {
    esc()
    expect(palette.snapshot()).toBe(step)
    expect(h.clear).not.toHaveBeenCalled()
  } finally {
    palette.set(null)
    stop()
  }
})

test('a foreign dialog keeps Escape even while our palette is open', () => {
  document.body.innerHTML =
    '<div class="rgp-palette" role="dialog"></div><div role="dialog" id="gh"><button id="b"></button></div>'
  const h = { selectAll: vi.fn(), clear: vi.fn() }
  const stop = installShortcuts(h)
  palette.set({ kind: 'root' })
  try {
    esc(document.getElementById('b')!)
    expect(palette.snapshot()).toEqual({ kind: 'root' })
    expect(h.clear).not.toHaveBeenCalled()
  } finally {
    palette.set(null)
    stop()
  }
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
