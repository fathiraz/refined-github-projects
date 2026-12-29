import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// The Find field's message is wired to the input by Primer's own FormControl, so this file
// renders the real FormControl and TextInput; every other control is the shared stub.
vi.mock('@primer/react', async () => {
  const { primerStub, realFormControl, realTextInput } = await import('./primer-stub')
  return { ...primerStub, FormControl: realFormControl, TextInput: realTextInput }
})

import type { ProjectItem } from '@/lib/github'
import { itemKey } from '@/lib/project-table-dom'
import { RenameBody } from '@/ui/rename-step'
import type { PaletteProps } from '@/ui/palette'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const item = (n: number): ProjectItem => ({
  itemId: `PVTI_${n}`,
  contentId: `CONTENT_${n}`,
  number: n,
  title: `Example task ${n}`,
  typename: 'Issue',
  repo: 'example-org/example-repo',
  repoId: 'R_1',
})
const all = [item(1), item(2)]

let host: HTMLElement
let root: Root

beforeEach(() => {
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

const props = {
  step: { kind: 'rename' },
  items: all,
  selected: new Set(all.map(itemKey)),
  fields: [],
  chips: [],
  recent: [],
  goTo: vi.fn(),
  close: vi.fn(),
  setBusy: vi.fn(),
} as unknown as PaletteProps

const find = () => host.querySelector<HTMLInputElement>('input')!
const type = (el: HTMLInputElement, value: string) =>
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, value)
    el.dispatchEvent(new Event('input', { bubbles: true }))
  })
/** The first checkbox on the step is "Use a regular expression". */
const useRegex = () => act(() => host.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click())

describe('the rename step reports a bad regular expression', () => {
  it('as the Find field’s own validation message, not a banner', () => {
    act(() => root.render(createElement(RenameBody, props)))
    expect(find().getAttribute('aria-invalid')).not.toBe('true')
    useRegex()
    type(find(), '(')

    const field = find()
    expect(field.getAttribute('aria-invalid')).toBe('true')
    const message = document.getElementById(field.getAttribute('aria-describedby') ?? '')
    expect(message?.textContent).toMatch(/\S/)
    expect(host.querySelector('section')).toBeNull()
    // "Find" still names the field.
    expect(host.querySelector(`label[for="${field.id}"]`)?.textContent).toBe('Find')
  })

  it('clears the message once the expression is valid again', () => {
    act(() => root.render(createElement(RenameBody, props)))
    useRegex()
    type(find(), '(')
    type(find(), 'task')
    expect(find().getAttribute('aria-invalid')).not.toBe('true')
    expect(find().getAttribute('aria-describedby') ?? '').toBe('')
  })
})
