import { beforeEach, describe, expect, it } from 'vitest'
import { createIssueDialog, ensureFieldsSlot, newRowRef, snapshotRows } from '@/lib/create-issue-dom'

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
              <div class="CreateIssueFormTitle-module__container__hhhhh"></div>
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
})

describe('newRowRef', () => {
  it('finds the row that was not there when the snapshot was taken', () => {
    mountRows([118, 119])
    snapshotRows()
    mountRows([121])
    expect(newRowRef()).toEqual({ owner: 'fathiraz', name: 'ghpira', number: 121 })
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
