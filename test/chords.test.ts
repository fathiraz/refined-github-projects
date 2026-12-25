import { describe, expect, it } from 'vitest'
import { chordFor, type KeyboardEventLike } from '@/lib/chords'

const ev = (over: Partial<KeyboardEventLike>): KeyboardEventLike => ({
  key: 'r',
  metaKey: false,
  ctrlKey: false,
  shiftKey: false,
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
})
