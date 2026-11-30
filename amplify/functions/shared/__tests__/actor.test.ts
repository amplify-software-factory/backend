import { describe, expect, it } from 'vitest'
import { canCallerTypeCall, readCallerType, resolveActor } from '../actor'

const USER = { sub: 'user-1' }
const STAFF = { groups: ['moderator'], sub: 'staff-1' }

describe('readCallerType', () => {
  it('is guest without a sub', () => {
    expect(readCallerType(null)).toBe('guest')
    expect(readCallerType({})).toBe('guest')
    expect(readCallerType({ sub: '' })).toBe('guest')
  })

  it('is user for a signed-in caller, and staff for one in a staff group', () => {
    expect(readCallerType(USER)).toBe('user')
    expect(readCallerType(STAFF)).toBe('staff')
    expect(readCallerType({ groups: ['other'], sub: 'user-1' })).toBe('user')
  })
})

describe('canCallerTypeCall', () => {
  it('admits staff on a user route, as allow.authenticated() does', () => {
    expect(canCallerTypeCall(['user'], 'staff')).toBe(true)
  })

  it('keeps a staff-only route closed to a plain user', () => {
    expect(canCallerTypeCall(['staff'], 'user')).toBe(false)
    expect(canCallerTypeCall(['staff'], 'staff')).toBe(true)
  })

  it('admits a guest only where the route names guest', () => {
    expect(canCallerTypeCall(['user'], 'guest')).toBe(false)
    expect(canCallerTypeCall(['guest', 'user'], 'guest')).toBe(true)
  })
})

describe('resolveActor', () => {
  it('builds the actor from the identity alone', () => {
    expect(resolveActor(USER)).toEqual({ type: 'user', userId: 'user-1' })
    expect(resolveActor(STAFF)).toEqual({ type: 'staff', userId: 'staff-1' })
  })

  it('throws for a caller with no sub', () => {
    expect(() => resolveActor(null)).toThrow()
  })
})
