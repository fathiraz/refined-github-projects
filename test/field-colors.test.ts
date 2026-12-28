import { describe, expect, it } from 'vitest'
import { optionSwatch } from '@/lib/field-colors'

describe('optionSwatch', () => {
  it('maps every ProjectV2 colour enum onto a Primer token', () => {
    expect(optionSwatch('GREEN')).toBe('var(--bgColor-success-emphasis)')
    expect(optionSwatch('PURPLE')).toBe('var(--bgColor-done-emphasis)')
    expect(optionSwatch('PINK')).toBe('var(--bgColor-sponsors-emphasis)')
  })

  it('falls back to neutral for a missing or unknown colour', () => {
    expect(optionSwatch(undefined)).toBe('var(--bgColor-neutral-emphasis)')
    expect(optionSwatch('CHARTREUSE')).toBe('var(--bgColor-neutral-emphasis)')
  })

  it('passes an API hex straight through, so no caller has to sniff which it got', () => {
    expect(optionSwatch('0075ca')).toBe('#0075ca')
    expect(optionSwatch('#d73a4a')).toBe('#d73a4a')
  })
})

describe('the label pill helper', () => {
  it('is gone: Primer\'s label token computes its own text colour', async () => {
    expect(await import('@/lib/field-colors')).not.toHaveProperty('hexSwatch')
  })
})
