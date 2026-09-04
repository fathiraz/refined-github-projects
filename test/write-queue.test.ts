import { expect, test } from 'bun:test'
import { AsyncQueuer } from '@tanstack/pacer'

test('queue runs tasks one at a time with a gap between them', async () => {
  const starts: number[] = []
  const q = new AsyncQueuer<number>(
    async () => {
      starts.push(Date.now())
      await new Promise((r) => setTimeout(r, 5))
    },
    { concurrency: 1, wait: 40, started: true },
  )

  q.addItem(1)
  q.addItem(2)
  await new Promise((r) => setTimeout(r, 200))

  expect(starts.length).toBe(2)
  expect(starts[1] - starts[0]).toBeGreaterThanOrEqual(40)
})
