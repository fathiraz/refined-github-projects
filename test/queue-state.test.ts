import { describe, expect, it } from 'vitest'
import {
  errorLog,
  type QueueFailure,
  type QueueState,
  queuePhase,
  queueTitle,
} from '@/lib/write-queue'

const base: QueueState = {
  title: 'Bulk update',
  verb: 'Updating',
  total: 0,
  done: 0,
  failed: 0,
  running: false,
  pausedUntil: null,
  current: null,
  failures: [],
}

const failure = (label: string, message: string): QueueFailure => ({
  task: { query: 'query', variables: {}, label },
  message,
})

describe('queuePhase', () => {
  it('is idle before anything is queued', () => {
    expect(queuePhase(base)).toBe('idle')
  })

  it('is running while writes are in flight', () => {
    expect(queuePhase({ ...base, total: 12, done: 7, running: true })).toBe('running')
  })

  it('reports paused ahead of running — the wait is what the user needs to see', () => {
    expect(
      queuePhase({ ...base, total: 12, done: 7, running: true, pausedUntil: Date.now() + 47_000 }),
    ).toBe('paused')
  })

  it('is partial when a settled run has failures', () => {
    expect(queuePhase({ ...base, total: 12, done: 10, failed: 2 })).toBe('partial')
  })

  it('is done when a settled run is clean', () => {
    expect(queuePhase({ ...base, total: 12, done: 12 })).toBe('done')
  })
})

describe('queueTitle', () => {
  it('counts one item in the singular', () => {
    expect(queueTitle({ ...base, title: 'Rename', total: 1 })).toBe('Rename · 1 item')
  })

  it('counts several items in the plural', () => {
    expect(queueTitle({ ...base, title: 'Rename', total: 12 })).toBe('Rename · 12 items')
  })
})

describe('errorLog', () => {
  it('pairs each item with its error, tab-separated for a spreadsheet paste', () => {
    const failures = [
      failure('Donation receipt PDF', '403 Forbidden'),
      failure('Refund flow', '500'),
    ]
    expect(errorLog(failures)).toBe('Donation receipt PDF\t403 Forbidden\nRefund flow\t500')
  })
})
