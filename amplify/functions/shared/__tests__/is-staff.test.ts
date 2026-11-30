import { describe, expect, it } from 'vitest'
import { isStaff } from '../is-staff'

describe('isStaff', () => {
  it('is true for an admin', () => {
    expect(isStaff({ groups: ['admin'] })).toBe(true)
  })

  it('is true for a moderator or support account', () => {
    expect(isStaff({ groups: ['moderator'] })).toBe(true)
    expect(isStaff({ groups: ['support'] })).toBe(true)
  })

  it('is true when staff is one of several groups', () => {
    expect(isStaff({ groups: ['beta-testers', 'admin'] })).toBe(true)
  })

  it('is false for an ordinary user with no groups', () => {
    expect(isStaff({ groups: [] })).toBe(false)
  })

  it('is false when groups is null, which AppSync sends for an ungrouped user', () => {
    expect(isStaff({ groups: null })).toBe(false)
  })

  it('is false for identity shapes with no groups field at all', () => {
    expect(isStaff({ sub: 'user-1' })).toBe(false)
  })

  it('is false for a missing or non-object identity', () => {
    expect(isStaff(null)).toBe(false)
    expect(isStaff(undefined)).toBe(false)
    expect(isStaff('admin')).toBe(false)
  })
})
