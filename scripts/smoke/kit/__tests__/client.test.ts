import { describe, expect, it } from 'vitest'
import { poll } from '../client.mts'

describe('poll', () => {
  it('returns the first value that is done', async () => {
    let calls = 0
    const value = await poll(
      async () => {
        calls += 1
        return calls
      },
      (n) => n === 3,
      { delayMs: 0 },
    )
    expect(value).toBe(3)
  })

  it('gives up after the attempts and returns the last value', async () => {
    let calls = 0
    const value = await poll(
      async () => {
        calls += 1
        return calls
      },
      () => false,
      { attempts: 4, delayMs: 0 },
    )
    expect(value).toBe(4)
  })
})
