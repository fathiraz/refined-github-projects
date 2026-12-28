import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * A browser-action popup is auto-sized from the document's intrinsic content.
 * Taking the shell out of flow (`position: fixed`) or sizing it against a
 * viewport that does not exist yet (`vh`/`dvh`) collapses the popup to Chrome's
 * minimum size. No layout engine is available here to assert that directly, so
 * this guards the CSS-level invariant instead; the real check is the live
 * toolbar-popup measurement.
 */
const css = readFileSync(resolve(process.cwd(), 'src/entries/popup/style.css'), 'utf8')

describe('popup shell sizing', () => {
  it('never takes the shell out of normal flow', () => {
    expect(css).not.toMatch(/position:\s*fixed/)
  })

  it('never sizes the popup against the viewport', () => {
    expect(css).not.toMatch(/\d(vh|dvh)\b/)
  })

  it('gives the document an explicit pixel width to measure', () => {
    expect(css).toMatch(/width:\s*320px/)
  })
})

describe('the disconnect link colour', () => {
  const token = readFileSync(resolve(process.cwd(), 'src/ui/token.css'), 'utf8')

  it('wins over Primer by specificity, not by !important', () => {
    expect(token).toMatch(
      /\.rgp-acct-footer \.rgp-disconnect-link\s*\{[^}]*color:\s*var\(--fgColor-danger\);/,
    )
    expect(token).not.toMatch(/!important/)
  })
})
