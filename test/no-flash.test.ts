import { readFileSync, readdirSync } from 'node:fs'
import { join, sep } from 'node:path'
import { describe, expect, it } from 'vitest'

/** Flash is deprecated in Primer 38.37; every message is a Banner or a plain note. */
const STILL_FLASH = new Set<string>()

const files = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? files(join(dir, e.name)) : [join(dir, e.name)],
  )

describe('Primer Flash', () => {
  it('is used nowhere in src', () => {
    const users = files('src')
      .filter((f) => /\.tsx?$/.test(f) && /\bFlash\b|BusyFlash/.test(readFileSync(f, 'utf8')))
      .map((f) => f.split(sep).join('/'))
      .filter((f) => !STILL_FLASH.has(f))
    expect(users).toEqual([])
  })
})
