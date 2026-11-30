/**
 * Tests for the Guest-tolerant caller id. It returns null where readCallerId throws, and both agree on every usable sub.
 */
import { describe, expect, it } from 'vitest'
import { readCallerId } from '../read-caller-id'
import { readOptionalCallerId } from '../read-optional-caller-id'

describe('readOptionalCallerId', () => {
  it('returns the sub of a signed-in caller, as readCallerId does', () => {
    expect(readOptionalCallerId({ sub: 'user-1' })).toBe('user-1')
    expect(readOptionalCallerId({ sub: 'user-1' })).toBe(readCallerId({ sub: 'user-1' }))
  })

  it('returns null for a Guest: no identity, an empty sub, or a sub that is not a string', () => {
    expect(readOptionalCallerId(undefined)).toBeNull()
    expect(readOptionalCallerId(null)).toBeNull()
    expect(readOptionalCallerId({})).toBeNull()
    expect(readOptionalCallerId({ sub: '' })).toBeNull()
    expect(readOptionalCallerId({ sub: 7 })).toBeNull()
  })
})
