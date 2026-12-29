import { spawnSync } from 'node:child_process'
import { describe, expect, it } from 'vitest'

// `bun test` is Bun's own runner. It ignores vitest.config.ts (no happy-dom, no WXT plugin) and fails
// most tests, so bunfig.toml preloads a guard that stops it with a pointer to `bun run test`.
const hasBun = spawnSync('bun', ['--version']).status === 0
// If the guard is ever lost, the child `bun test` runs this file again; the probe flag skips it there.
const isProbe = process.env.RGP_BUN_GUARD_PROBE === '1'

describe('bun test guard', () => {
  it.skipIf(!hasBun || isProbe)('stops `bun test` and points at `bun run test`', () => {
    const run = spawnSync('bun', ['test', 'test/bun-test-guard.test.ts'], {
      cwd: process.cwd(),
      encoding: 'utf8',
      env: { ...process.env, RGP_BUN_GUARD_PROBE: '1' },
    })
    expect(run.status).not.toBe(0)
    // The guard's own sentence: `bun run test` alone would also match this file's test title in Bun's output.
    expect(run.stdout + run.stderr).toContain("This project's tests run on vitest")
    expect(run.stdout + run.stderr).toContain('bun run test')
  })
})
