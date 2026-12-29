import { describe, expect, it } from 'vitest'
import { chordFor, formatCombo, isMacPlatform, type KeyboardEventLike } from '@/lib/keyboard'

const ev = (over: Partial<KeyboardEventLike>): KeyboardEventLike => ({
  key: 'r',
  metaKey: false,
  ctrlKey: false,
  shiftKey: false,
  altKey: false,
  inInput: false,
  ...over,
})

describe('chordFor', () => {
  it('opens rename on a bare R and on cmd-shift-R', () => {
    expect(chordFor(ev({ key: 'r' }), 3)).toEqual({ kind: 'rename' })
    expect(chordFor(ev({ key: 'R', metaKey: true, shiftKey: true }), 3)).toEqual({ kind: 'rename' })
  })

  it('maps the mockup chords for reorder and the field palette', () => {
    expect(chordFor(ev({ key: 'o' }), 3)).toEqual({ kind: 'reorder' })
    expect(chordFor(ev({ key: 'j', metaKey: true, shiftKey: true }), 3)).toEqual({ kind: 'reorder' })
    expect(chordFor(ev({ key: 'e', metaKey: true, shiftKey: true }), 3)).toEqual({ kind: 'root' })
  })

  it('binds D to deep duplicate at a selection of one and to delete from two', () => {
    expect(chordFor(ev({ key: 'd' }), 1)).toEqual({ kind: 'duplicate' })
    expect(chordFor(ev({ key: 'd' }), 2)).toEqual({ kind: 'delete' })
    expect(chordFor(ev({ key: 'd' }), 40)).toEqual({ kind: 'delete' })
    expect(chordFor(ev({ key: 'd' }), 0)).toBeNull()
  })

  it('starts delete from the Delete key', () => {
    expect(chordFor(ev({ key: 'Delete' }), 1)).toEqual({ kind: 'delete' })
    expect(chordFor(ev({ key: 'Delete' }), 5)).toEqual({ kind: 'delete' })
  })

  it('starts delete from cmd-shift-backspace', () => {
    expect(chordFor(ev({ key: 'Backspace', metaKey: true, shiftKey: true }), 2)).toEqual({
      kind: 'delete',
    })
    expect(chordFor(ev({ key: 'Backspace', ctrlKey: true, shiftKey: true }), 2)).toEqual({
      kind: 'delete',
    })
  })

  it('needs a selection to delete, and a bare Backspace or cmd-backspace is not delete', () => {
    expect(chordFor(ev({ key: 'Delete' }), 0)).toBeNull()
    expect(chordFor(ev({ key: 'Backspace', metaKey: true, shiftKey: true }), 0)).toBeNull()
    expect(chordFor(ev({ key: 'Backspace' }), 3)).toBeNull()
    expect(chordFor(ev({ key: 'Backspace', metaKey: true }), 3)).toBeNull()
  })

  it('never deletes from a text field, where those keys edit the text', () => {
    expect(chordFor(ev({ key: 'Delete', inInput: true }), 3)).toBeNull()
    expect(chordFor(ev({ key: 'd', inInput: true }), 3)).toBeNull()
    expect(
      chordFor(ev({ key: 'Backspace', metaKey: true, shiftKey: true, inInput: true }), 3),
    ).toBeNull()
  })

  it('starts transfer from a bare T', () => {
    expect(chordFor(ev({ key: 't' }), 1)).toEqual({ kind: 'transfer' })
    expect(chordFor(ev({ key: 'T' }), 5)).toEqual({ kind: 'transfer' })
  })

  it('starts transfer from cmd-shift-M', () => {
    expect(chordFor(ev({ key: 'M', metaKey: true, shiftKey: true }), 2)).toEqual({
      kind: 'transfer',
    })
    expect(chordFor(ev({ key: 'm', ctrlKey: true, shiftKey: true }), 2)).toEqual({
      kind: 'transfer',
    })
  })

  it('needs a selection to transfer, and cmd-M without shift is left to the browser', () => {
    expect(chordFor(ev({ key: 't' }), 0)).toBeNull()
    expect(chordFor(ev({ key: 'M', metaKey: true, shiftKey: true }), 0)).toBeNull()
    expect(chordFor(ev({ key: 'm', metaKey: true }), 3)).toBeNull()
  })

  it('never types a bare T as transfer, but cmd-shift-M still works from the bar input', () => {
    expect(chordFor(ev({ key: 't', inInput: true }), 3)).toBeNull()
    expect(chordFor(ev({ key: 'M', metaKey: true, shiftKey: true, inInput: true }), 3)).toEqual({
      kind: 'transfer',
    })
  })

  it('never fires a bare letter while a text field has focus', () => {
    expect(chordFor(ev({ key: 'r', inInput: true }), 3)).toBeNull()
    expect(chordFor(ev({ key: 'R', metaKey: true, shiftKey: true, inInput: true }), 3)).toEqual({
      kind: 'rename',
    })
  })

  it('needs a selection for every chord except the palette itself', () => {
    expect(chordFor(ev({ key: 'r' }), 0)).toBeNull()
    expect(chordFor(ev({ key: 'k', metaKey: true }), 0)).toEqual({ kind: 'root' })
  })

  it('opens export from cmd-shift-V with a selection, and never from inside a text field', () => {
    expect(chordFor(ev({ key: 'V', metaKey: true, shiftKey: true }), 2)).toEqual({ kind: 'export' })
    expect(chordFor(ev({ key: 'v', ctrlKey: true, shiftKey: true }), 1)).toEqual({ kind: 'export' })
    expect(chordFor(ev({ key: 'V', metaKey: true, shiftKey: true }), 0)).toBeNull()
    // In a text field it is "paste and match style".
    expect(chordFor(ev({ key: 'V', metaKey: true, shiftKey: true, inInput: true }), 2)).toBeNull()
    expect(chordFor(ev({ key: 'v', metaKey: true }), 2)).toBeNull()
  })

  it('opens random assign from a bare A, and never while typing in a text field', () => {
    expect(chordFor(ev({ key: 'a' }), 1)).toEqual({ kind: 'assign' })
    expect(chordFor(ev({ key: 'A' }), 4)).toEqual({ kind: 'assign' })
    expect(chordFor(ev({ key: 'a' }), 0)).toBeNull()
    expect(chordFor(ev({ key: 'a', inInput: true }), 3)).toBeNull()
  })

  it('opens random assign from cmd-shift-A with a selection, even from the bar input', () => {
    expect(chordFor(ev({ key: 'A', metaKey: true, shiftKey: true }), 2)).toEqual({ kind: 'assign' })
    expect(chordFor(ev({ key: 'a', ctrlKey: true, shiftKey: true, inInput: true }), 1)).toEqual({
      kind: 'assign',
    })
    expect(chordFor(ev({ key: 'A', metaKey: true, shiftKey: true }), 0)).toBeNull()
    expect(chordFor(ev({ key: 'a', metaKey: true }), 2)).toBeNull()
  })

  it('opens the Mark step from cmd-shift-X, never at zero selection', () => {
    expect(chordFor(ev({ key: 'X', metaKey: true, shiftKey: true }), 3)).toEqual({ kind: 'mark' })
    expect(chordFor(ev({ key: 'x', ctrlKey: true, shiftKey: true, inInput: true }), 1)).toEqual({
      kind: 'mark',
    })
    expect(chordFor(ev({ key: 'X', metaKey: true, shiftKey: true }), 0)).toBeNull()
    expect(chordFor(ev({ key: 'x', metaKey: true }), 3)).toBeNull()
  })

  it('opens the Mark step from cmd-shift-O, never at zero selection', () => {
    expect(chordFor(ev({ key: 'O', metaKey: true, shiftKey: true }), 3)).toEqual({ kind: 'mark' })
    expect(chordFor(ev({ key: 'o', ctrlKey: true, shiftKey: true, inInput: true }), 1)).toEqual({
      kind: 'mark',
    })
    expect(chordFor(ev({ key: 'O', metaKey: true, shiftKey: true }), 0)).toBeNull()
    expect(chordFor(ev({ key: 'o', metaKey: true }), 3)).toBeNull()
  })

  it('opens the Mark step from cmd-shift-F, never at zero selection', () => {
    expect(chordFor(ev({ key: 'F', metaKey: true, shiftKey: true }), 3)).toEqual({ kind: 'mark' })
    expect(chordFor(ev({ key: 'f', ctrlKey: true, shiftKey: true, inInput: true }), 1)).toEqual({
      kind: 'mark',
    })
    expect(chordFor(ev({ key: 'F', metaKey: true, shiftKey: true }), 0)).toBeNull()
    expect(chordFor(ev({ key: 'f', metaKey: true }), 3)).toBeNull()
  })

  it('opens the Lock step from cmd-shift-L, never at zero selection', () => {
    expect(chordFor(ev({ key: 'L', metaKey: true, shiftKey: true }), 3)).toEqual({ kind: 'lock' })
    expect(chordFor(ev({ key: 'l', ctrlKey: true, shiftKey: true, inInput: true }), 1)).toEqual({
      kind: 'lock',
    })
    expect(chordFor(ev({ key: 'L', metaKey: true, shiftKey: true }), 0)).toBeNull()
    expect(chordFor(ev({ key: 'l', metaKey: true }), 3)).toBeNull()
  })

  it('opens Deep duplicate from cmd-shift-D only when exactly one item is selected', () => {
    expect(chordFor(ev({ key: 'D', metaKey: true, shiftKey: true }), 1)).toEqual({
      kind: 'duplicate',
    })
    expect(chordFor(ev({ key: 'd', ctrlKey: true, shiftKey: true, inInput: true }), 1)).toEqual({
      kind: 'duplicate',
    })
    expect(chordFor(ev({ key: 'D', metaKey: true, shiftKey: true }), 2)).toBeNull()
    expect(chordFor(ev({ key: 'D', metaKey: true, shiftKey: true }), 0)).toBeNull()
    expect(chordFor(ev({ key: 'd', metaKey: true }), 1)).toBeNull()
  })

  it('opens the palette root from a bare E and Mark from a bare M, but not in a text field, with Shift or Alt, or at zero', () => {
    expect(chordFor(ev({ key: 'e' }), 2)).toEqual({ kind: 'root' })
    expect(chordFor(ev({ key: 'E' }), 1)).toEqual({ kind: 'root' })
    expect(chordFor(ev({ key: 'm' }), 2)).toEqual({ kind: 'mark' })
    for (const key of ['e', 'm']) {
      expect(chordFor(ev({ key }), 0)).toBeNull()
      expect(chordFor(ev({ key, inInput: true }), 2)).toBeNull()
      expect(chordFor(ev({ key, shiftKey: true }), 2)).toBeNull()
      expect(chordFor(ev({ key, altKey: true }), 2)).toBeNull()
    }
  })

  it('ignores a bare chord with Shift or Alt held, as main did', () => {
    for (const key of ['r', 'o', 'a', 'd', 'c', 'p', 'l', 't', 'Delete']) {
      expect(chordFor(ev({ key }), 1)).not.toBeNull()
      expect(chordFor(ev({ key, shiftKey: true }), 1)).toBeNull()
      expect(chordFor(ev({ key, altKey: true }), 1)).toBeNull()
    }
  })

  it('opens the palette root from cmd-shift-B with a selection, even from a text field', () => {
    expect(chordFor(ev({ key: 'B', metaKey: true, shiftKey: true }), 2)).toEqual({ kind: 'root' })
    expect(chordFor(ev({ key: 'b', ctrlKey: true, shiftKey: true, inInput: true }), 1)).toEqual({
      kind: 'root',
    })
    expect(chordFor(ev({ key: 'B', metaKey: true, shiftKey: true }), 0)).toBeNull()
    expect(chordFor(ev({ key: 'b', metaKey: true }), 2)).toBeNull()
  })

  it('ignores every bare chord when single-key shortcuts are turned off, while keeping modifier combos', () => {
    for (const key of ['r', 'o', 'a', 'd', 'c', 'p', 'l', 'e', 'm', 't', 'Delete']) {
      expect(chordFor(ev({ key }), 1, false), key).toBeNull()
    }
    expect(chordFor(ev({ key: 'd' }), 2, false)).toBeNull()
    expect(chordFor(ev({ key: 'k', metaKey: true }), 0, false)).toEqual({ kind: 'root' })
    expect(chordFor(ev({ key: 'R', metaKey: true, shiftKey: true }), 2, false)).toEqual({
      kind: 'rename',
    })
    expect(chordFor(ev({ key: 'M', ctrlKey: true, shiftKey: true }), 2, false)).toEqual({
      kind: 'transfer',
    })
  })
})

describe('platform shortcut hints', () => {
  it('detects macOS vs Windows and Linux from navigator fields', () => {
    expect(isMacPlatform({ platform: 'MacIntel' })).toBe(true)
    expect(isMacPlatform({ userAgentData: { platform: 'macOS' } })).toBe(true)
    expect(isMacPlatform({ platform: 'Win32' })).toBe(false)
    expect(isMacPlatform({ platform: 'Linux x86_64' })).toBe(false)
  })

  it('renders ⌘/⇧/⌫ on macOS and Ctrl+/Shift+/Backspace on Windows and Linux', () => {
    expect(formatCombo('⌘⇧V', true)).toBe('⌘⇧V')
    expect(formatCombo('⌘⇧V', false)).toBe('Ctrl+Shift+V')
    expect(formatCombo('⌘⇧⌫', false)).toBe('Ctrl+Shift+Backspace')
    expect(formatCombo('R', false)).toBe('R')
  })
})
