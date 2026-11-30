/**
 * Tests for the role name and base level readers. A role name is free text up to 60 characters, and a base level
 * must be one the platform defines.
 */
import { describe, expect, it } from 'vitest'
import { ApiError } from '../../shared/api-error'
import { readBaseLevel, readRoleName } from '../role-policy'

const refusedWith = (read: () => unknown): string | null => {
  try {
    read()
    return null
  } catch (error) {
    return error instanceof ApiError ? error.code : null
  }
}

describe('readRoleName', () => {
  it('trims a name of up to 60 characters', () => {
    expect(readRoleName('  Web developer ')).toBe('Web developer')
    expect(readRoleName('r'.repeat(60))).toHaveLength(60)
  })

  it('refuses an empty name and a name over 60 characters', () => {
    expect(refusedWith(() => readRoleName('   '))).toBe('ARGUMENT_REQUIRED')
    expect(refusedWith(() => readRoleName('r'.repeat(61)))).toBe('ORGANIZATION_ROLE_NAME_TOO_LONG')
  })
})

describe('readBaseLevel', () => {
  it('refuses a value the platform does not define', () => {
    expect(refusedWith(() => readBaseLevel('GOD_MODE'))).toBe('ARGUMENT_INVALID')
    expect(refusedWith(() => readBaseLevel(undefined))).toBe('ARGUMENT_INVALID')
  })
})
