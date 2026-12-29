import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { FieldIcon } from '@/ui/palette'

const markup = (dataType: string) => renderToStaticMarkup(createElement(FieldIcon, { dataType }))

// The generic fallback is the typography icon; a root row for a built-in field must not use it.
describe('root row icons', () => {
  const fallback = markup('TEXT')

  it.each([
    ['RGP_ASSIGNEES', 'octicon-person'],
    ['RGP_LABELS', 'octicon-tag'],
    ['RGP_COMMENT', 'octicon-comment'],
    ['RGP_PARENT', 'octicon-issue-tracks'],
    ['RGP_BLOCKING', 'octicon-issue-tracks'],
    ['RGP_BLOCKED_BY', 'octicon-blocked'],
  ])('%s uses a matching icon, not the default', (dataType, cls) => {
    const html = markup(dataType)
    expect(html).not.toBe(fallback)
    expect(html).toContain(cls)
  })
})
