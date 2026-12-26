import { beforeEach, describe, expect, it } from 'vitest'
import {
  addItemGroup,
  clearAddItemGroup,
  clearCreateClick,
  createIssueDialog,
  createWasClicked,
  decideApply,
  ensureFieldsSlot,
  newRowRef,
  snapshotRows,
  watchAddItemGroup,
  watchCreateClick,
  watchCreateKey,
} from '@/lib/create-issue-dom'
import { realGroupHeader } from './group-header-fixture'

/** The live dialog, minus everything RGP never touches. Hashes differ from
 *  the ones captured in the browser on purpose: GitHub regenerates them on
 *  every deploy, so a selector that matches these is a selector that survives. */
function mountDialog(): HTMLElement {
  document.body.innerHTML = `
    <div class="prc-Dialog-Backdrop-aaaaa">
      <div role="dialog" class="prc-Dialog-Dialog-bbbbb CreateIssueDialogContainer-module__container__ccccc">
        <div class="prc-Dialog-Header-ddddd"><h1 class="prc-Dialog-Title-eeeee">New issue</h1></div>
        <div class="prc-ScrollableRegion-ScrollableRegion--fffff">
          <div class="tmp-p-3">
            <div class="CreateIssue-module__CreateIssueContainer__ggggg">
              <div class="CreateIssueFormTitle-module__container__hhhhh"><input placeholder="Title" /></div>
              <div><div class="CreateIssueForm-module__commentBox__iiiii"></div></div>
              <div class="MetadataFooter-module__MetadataFooterContainer__jjjjj"></div>
            </div>
          </div>
        </div>
        <div class="prc-Dialog-Footer-kkkkk">
          <div class="CreateIssueFooter-module__container__lllll">
            <div class="sr-only" data-testid="issue-created-announcement"></div>
            <button data-testid="create-issue-button">Create</button>
          </div>
        </div>
      </div>
    </div>`
  return document.querySelector<HTMLElement>('[role="dialog"]')!
}

const setTitle = (text: string) =>
  (document.querySelector<HTMLInputElement>('input[placeholder="Title"]')!.value = text)

function mountRows(numbers: number[]): void {
  document.body.insertAdjacentHTML(
    'beforeend',
    numbers
      .map(
        (n) =>
          `<div role="row"><div role="gridcell"><a href="/fathiraz/ghpira/issues/${n}">i${n}</a></div></div>`,
      )
      .join(''),
  )
}

beforeEach(() => {
  document.body.innerHTML = ''
})

describe('createIssueDialog', () => {
  it('finds the dialog by its stable class prefix', () => {
    const dialog = mountDialog()
    expect(createIssueDialog()).toBe(dialog)
  })

  it('ignores an unrelated dialog on the page', () => {
    document.body.innerHTML = `<div role="dialog" class="prc-Dialog-Dialog-zzzzz">Delete?</div>`
    expect(createIssueDialog()).toBeNull()
  })

  it('returns null once the dialog is gone', () => {
    mountDialog()
    document.body.innerHTML = ''
    expect(createIssueDialog()).toBeNull()
  })
})

describe('ensureFieldsSlot', () => {
  it('lands under the description and above the metadata footer', () => {
    const slot = ensureFieldsSlot(mountDialog())
    expect(slot.previousElementSibling?.querySelector('[class*="commentBox"]')).not.toBeNull()
    expect(slot.nextElementSibling?.className).toContain('MetadataFooter')
  })

  it('is idempotent — a second call reuses the same node', () => {
    const dialog = mountDialog()
    expect(ensureFieldsSlot(dialog)).toBe(ensureFieldsSlot(dialog))
    expect(dialog.querySelectorAll('.rgp-ci-slot')).toHaveLength(1)
  })

  it('re-creates the slot after GitHub re-renders the container over it', () => {
    const dialog = mountDialog()
    ensureFieldsSlot(dialog).remove()
    expect(dialog.querySelectorAll('.rgp-ci-slot')).toHaveLength(0)
    ensureFieldsSlot(dialog)
    expect(dialog.querySelectorAll('.rgp-ci-slot')).toHaveLength(1)
  })

  it('moves under the description when GitHub mounts the title and description after the footer', () => {
    document.body.innerHTML = `
      <div role="dialog" class="CreateIssueDialogContainer-module__container__ccccc">
        <div class="CreateIssue-module__CreateIssueContainer__ggggg">
          <div class="MetadataFooter-module__MetadataFooterContainer__jjjjj"></div>
        </div>
      </div>`
    const dialog = document.querySelector<HTMLElement>('[role="dialog"]')!
    const container = dialog.querySelector<HTMLElement>('[class*="CreateIssueContainer"]')!
    const footer = container.querySelector<HTMLElement>('[class*="MetadataFooter"]')!
    const slot = ensureFieldsSlot(dialog)

    // React inserts what mounts late before the footer, i.e. after the slot.
    const title = document.createElement('div')
    title.className = 'CreateIssueFormTitle-module__container__hhhhh'
    const description = document.createElement('div')
    description.innerHTML = '<div class="CreateIssueForm-module__commentBox__iiiii"></div>'
    container.insertBefore(title, footer)
    container.insertBefore(description, footer)

    expect(ensureFieldsSlot(dialog)).toBe(slot)
    expect(dialog.querySelectorAll('.rgp-ci-slot')).toHaveLength(1)
    expect(slot.nextElementSibling).toBe(footer)
    expect(slot.previousElementSibling?.querySelector('[class*="commentBox"]')).not.toBeNull()
  })

  it('leaves the slot where it is while focus is inside it', () => {
    const dialog = mountDialog()
    const slot = ensureFieldsSlot(dialog)
    slot.innerHTML = '<input />'
    slot.querySelector('input')!.focus()
    const container = dialog.querySelector<HTMLElement>('[class*="CreateIssueContainer"]')!
    container.insertBefore(document.createElement('div'), slot.nextElementSibling)

    expect(ensureFieldsSlot(dialog)).toBe(slot)
    expect(slot.nextElementSibling?.className).not.toContain('MetadataFooter')
  })
})

describe('newRowRef', () => {
  it('finds the row that was not there when the snapshot was taken', () => {
    mountRows([118, 119])
    snapshotRows()
    mountRows([121])
    expect(newRowRef()).toEqual({ owner: 'fathiraz', name: 'ghpira', number: 121 })
  })

  it('treats the same number in another repository as a new row', () => {
    mountRows([12])
    snapshotRows()
    document.body.insertAdjacentHTML(
      'beforeend',
      '<div role="row"><div role="gridcell"><a href="/fathiraz/other/issues/12">i12</a></div></div>',
    )
    expect(newRowRef()).toEqual({ owner: 'fathiraz', name: 'other', number: 12 })
  })

  it('returns null while nothing new has landed', () => {
    mountRows([118, 119])
    snapshotRows()
    expect(newRowRef()).toBeNull()
  })

  it('ignores a row remounted by the virtualiser', () => {
    mountRows([118, 119])
    snapshotRows()
    document.body.innerHTML = ''
    mountRows([119, 118])
    expect(newRowRef()).toBeNull()
  })

  it('re-arms after a snapshot, so Create more finds only the next issue', () => {
    mountRows([118])
    snapshotRows()
    mountRows([121])
    expect(newRowRef()?.number).toBe(121)
    snapshotRows()
    expect(newRowRef()).toBeNull()
    mountRows([122])
    expect(newRowRef()?.number).toBe(122)
  })
})

describe('decideApply', () => {
  it('never applies without evidence the Create button was clicked', () => {
    expect(
      decideApply({ hadDialog: true, hasDialog: false, hasNewRow: false, clicked: false }),
    ).toBe('none')
    expect(decideApply({ hadDialog: true, hasDialog: true, hasNewRow: true, clicked: false })).toBe(
      'none',
    )
  })

  it('never applies just because the dialog appeared', () => {
    expect(
      decideApply({ hadDialog: false, hasDialog: true, hasNewRow: false, clicked: true }),
    ).toBe('none')
  })

  it('applies once a new row appears while "Create more" keeps the dialog open', () => {
    expect(decideApply({ hadDialog: true, hasDialog: true, hasNewRow: true, clicked: true })).toBe(
      'apply',
    )
  })

  it('waits for the new row before applying while the dialog is still open', () => {
    expect(decideApply({ hadDialog: true, hasDialog: true, hasNewRow: false, clicked: true })).toBe(
      'none',
    )
  })

  it('applies once the dialog closes after a click, even with no row yet', () => {
    expect(
      decideApply({ hadDialog: true, hasDialog: false, hasNewRow: false, clicked: true }),
    ).toBe('apply')
  })

  it('never applies when there was never a dialog to begin with', () => {
    expect(
      decideApply({ hadDialog: false, hasDialog: false, hasNewRow: false, clicked: true }),
    ).toBe('none')
  })
})

describe('watchCreateClick / createWasClicked / clearCreateClick', () => {
  it('records a click on the Create button, including a click on a child element', () => {
    mountDialog()
    setTitle('Plan the launch')
    clearCreateClick()
    const stop = watchCreateClick()
    const button = document.querySelector('[data-testid="create-issue-button"]')!
    button.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    expect(createWasClicked()).toBe(true)
    stop()
  })

  it('ignores a click anywhere else in the dialog', () => {
    mountDialog()
    clearCreateClick()
    const stop = watchCreateClick()
    document.querySelector('h1')!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    expect(createWasClicked()).toBe(false)
    stop()
  })

  it('clears on demand, so the next click is evidence only for the next row', () => {
    mountDialog()
    setTitle('Plan the launch')
    const stop = watchCreateClick()
    document
      .querySelector('[data-testid="create-issue-button"]')!
      .dispatchEvent(new MouseEvent('click', { bubbles: true }))
    expect(createWasClicked()).toBe(true)
    clearCreateClick()
    expect(createWasClicked()).toBe(false)
    stop()
  })

  it('ignores a click on Create while the title is empty or blank, which GitHub refuses', () => {
    mountDialog()
    clearCreateClick()
    const stop = watchCreateClick()
    const button = document.querySelector('[data-testid="create-issue-button"]')!
    button.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    expect(createWasClicked()).toBe(false)
    setTitle('   ')
    button.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    expect(createWasClicked()).toBe(false)
    stop()
  })

  it('fails closed when the dialog around the click has no title input', () => {
    mountDialog()
    document.querySelector('input[placeholder="Title"]')!.remove()
    clearCreateClick()
    const stop = watchCreateClick()
    document
      .querySelector('[data-testid="create-issue-button"]')!
      .dispatchEvent(new MouseEvent('click', { bubbles: true }))
    expect(createWasClicked()).toBe(false)
    stop()
  })
})

describe('watchCreateKey', () => {
  it('ignores a Cmd+Enter dispatched on the document itself, which is not an element', () => {
    clearCreateClick()
    const stop = watchCreateKey()
    const errors: unknown[] = []
    const onError = (e: Event) => errors.push(e)
    window.addEventListener('error', onError)

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', metaKey: true }))

    window.removeEventListener('error', onError)
    stop()
    expect(errors).toEqual([])
    expect(createWasClicked()).toBe(false)
  })
})

describe('clearAddItemGroup', () => {
  it('reflects the bare group name, and resets it so a later ungrouped session shows none', () => {
    document.body.innerHTML = `
      ${realGroupHeader('Sprint 13')}
      <div role="row"><div role="gridcell"><input role="combobox" /></div></div>`
    const stop = watchAddItemGroup()
    const input = document.querySelector('input[role="combobox"]')!
    input.dispatchEvent(new FocusEvent('focusin', { bubbles: true }))
    expect(addItemGroup()).toBe('Sprint 13')
    clearAddItemGroup()
    expect(addItemGroup()).toBeNull()
    stop()
  })
})
