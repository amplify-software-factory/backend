/**
 * Tests for the caller's own id. Every mutation that takes no id relies on it, so an identity without a usable `sub`
 * must be refused, and an empty `sub` is the same as none.
 */
import { describe, expect, it } from 'vitest'
import { readCallerId } from '../read-caller-id'

describe('readCallerId', () => {
  it('returns the Cognito sub of a signed-in caller', () => {
    expect(readCallerId({ sub: 'user-1', username: 'a' })).toBe('user-1')
  })

  it('refuses an identity with no sub, an empty sub, or a sub that is not a string', () => {
    expect(() => readCallerId({})).toThrow('requires a signed-in caller')
    expect(() => readCallerId({ sub: '' })).toThrow('requires a signed-in caller')
    expect(() => readCallerId({ sub: 7 })).toThrow('requires a signed-in caller')
  })

  it('refuses a missing or non-object identity', () => {
    expect(() => readCallerId(undefined)).toThrow('requires a signed-in caller')
    expect(() => readCallerId(null)).toThrow('requires a signed-in caller')
    expect(() => readCallerId('user-1')).toThrow('requires a signed-in caller')
  })
})
