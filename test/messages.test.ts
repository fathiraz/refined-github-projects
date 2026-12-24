import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const hoisted = vi.hoisted(() => ({ send: vi.fn() }))

vi.mock('@webext-core/messaging', () => ({
  defineExtensionMessaging: () => ({ sendMessage: hoisted.send, onMessage: vi.fn() }),
}))

import { sendMessage } from '@/lib/messages'

const WAKING = new Error('Could not establish connection. Receiving end does not exist.')

describe('sendMessage', () => {
  beforeEach(() => {
    hoisted.send.mockReset()
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('passes a reply straight through', async () => {
    hoisted.send.mockResolvedValue({ ok: true, data: 1 })
    await expect(sendMessage('githubGraphql', { query: 'q', variables: {} })).resolves.toEqual({
      ok: true,
      data: 1,
    })
    expect(hoisted.send).toHaveBeenCalledTimes(1)
    expect(hoisted.send).toHaveBeenCalledWith('githubGraphql', { query: 'q', variables: {} })
  })

  it('retries once, after 300 ms, when the service worker is still waking', async () => {
    hoisted.send.mockRejectedValueOnce(WAKING).mockResolvedValueOnce(null)
    const reply = sendMessage('getTokenStatus', undefined)

    await vi.advanceTimersByTimeAsync(299)
    expect(hoisted.send).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)
    await expect(reply).resolves.toBeNull()
    expect(hoisted.send).toHaveBeenCalledTimes(2)
  })

  it('treats a missing receiving end as a wake as well', async () => {
    hoisted.send
      .mockRejectedValueOnce(new Error('Receiving end does not exist'))
      .mockResolvedValueOnce(null)
    const reply = sendMessage('getTokenStatus', undefined)
    await vi.advanceTimersByTimeAsync(300)
    await expect(reply).resolves.toBeNull()
  })

  it('gives up after that one retry', async () => {
    hoisted.send.mockRejectedValue(WAKING)
    const reply = sendMessage('getTokenStatus', undefined)
    const caught = expect(reply).rejects.toThrow('Receiving end does not exist')
    await vi.advanceTimersByTimeAsync(1_000)
    await caught
    expect(hoisted.send).toHaveBeenCalledTimes(2)
  })

  it('does not retry any other failure', async () => {
    hoisted.send.mockRejectedValue(new Error('something else'))
    await expect(sendMessage('getTokenStatus', undefined)).rejects.toThrow('something else')
    expect(hoisted.send).toHaveBeenCalledTimes(1)
  })

  it('keeps the tab target on the retry', async () => {
    hoisted.send.mockRejectedValueOnce(WAKING).mockResolvedValueOnce(null)
    const reply = sendMessage('getTokenStatus', undefined, 42)
    await vi.advanceTimersByTimeAsync(300)
    await reply
    expect(hoisted.send).toHaveBeenLastCalledWith('getTokenStatus', undefined, 42)
  })
})
