/**
 * Tests for `clear…` flags. Sending a flag with a value for the same field is contradictory and must be refused, so a
 * client bug cannot silently pick one of the two.
 */
import { describe, expect, it } from 'vitest'
import { ApiError } from '../api-error'
import { readClearFlag } from '../read-clear-flag'

describe('readClearFlag', () => {
  it('is false when the flag is absent, null, or false', () => {
    expect(readClearFlag(undefined, undefined, 'website')).toBe(false)
    expect(readClearFlag(null, undefined, 'website')).toBe(false)
    expect(readClearFlag(false, undefined, 'website')).toBe(false)
  })

  it('is true when the flag is set and the field has no value', () => {
    expect(readClearFlag(true, undefined, 'website')).toBe(true)
    expect(readClearFlag(true, null, 'website')).toBe(true)
  })

  it('refuses a set flag sent together with a value for the same field', () => {
    try {
      readClearFlag(true, 'https://example.com', 'website')
      expect.unreachable('a contradictory flag must throw')
    } catch (error) {
      expect(error).toBeInstanceOf(ApiError)
      expect((error as ApiError).code).toBe('ARGUMENT_INVALID')
      expect((error as ApiError).options.fieldErrors?.[0]?.field).toBe('website')
    }
  })

  it('does not refuse a value when the flag is not set', () => {
    expect(readClearFlag(false, 'https://example.com', 'website')).toBe(false)
  })
})
