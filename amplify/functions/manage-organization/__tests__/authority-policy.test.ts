/**
 * Authority is decided from three rows. Each level, and each way to have none, has one case here.
 */
import { describe, expect, it } from 'vitest'
import {
  describeMemberAuthority,
  hasAuthority,
  resolveOrganizationAuthority,
} from '../authority-policy'

const ACTIVE_ORG = { ownerUserId: 'owner-1', status: 'ACTIVE' }
const ADMIN_ROLE = { baseLevel: 'ADMIN' }
const STANDARD_ROLE = { baseLevel: 'STANDARD' }

describe('resolveOrganizationAuthority', () => {
  it('makes the owner OWNER, whatever role their membership holds', () => {
    expect(
      resolveOrganizationAuthority({
        callerId: 'owner-1',
        membership: { roleId: 'role-viewer', status: 'ACTIVE' },
        organization: ACTIVE_ORG,
        role: STANDARD_ROLE,
      }),
    ).toBe('OWNER')
  })

  it('makes an active member on a role of base level ADMIN an ADMIN', () => {
    expect(
      resolveOrganizationAuthority({
        callerId: 'user-2',
        membership: { roleId: 'role-admin', status: 'ACTIVE' },
        organization: ACTIVE_ORG,
        role: ADMIN_ROLE,
      }),
    ).toBe('ADMIN')
  })

  it('makes an active member on any other role a MEMBER', () => {
    expect(
      resolveOrganizationAuthority({
        callerId: 'user-2',
        membership: { roleId: 'role-standard', status: 'ACTIVE' },
        organization: ACTIVE_ORG,
        role: STANDARD_ROLE,
      }),
    ).toBe('MEMBER')
  })

  it.each(['INVITED', 'SUSPENDED', 'REMOVED'])(
    'gives a %s membership no authority, owner included',
    (status) => {
      expect(
        resolveOrganizationAuthority({
          callerId: 'owner-1',
          membership: { roleId: 'role-admin', status },
          organization: ACTIVE_ORG,
          role: ADMIN_ROLE,
        }),
      ).toBe('NONE')
    },
  )

  it('gives a stranger, or a missing organization, no authority', () => {
    expect(
      resolveOrganizationAuthority({
        callerId: 'user-2',
        membership: undefined,
        organization: ACTIVE_ORG,
        role: undefined,
      }),
    ).toBe('NONE')
    expect(
      resolveOrganizationAuthority({
        callerId: 'user-2',
        membership: { roleId: 'role-admin', status: 'ACTIVE' },
        organization: undefined,
        role: ADMIN_ROLE,
      }),
    ).toBe('NONE')
  })

  it('gives a malformed membership with no role no authority', () => {
    expect(
      resolveOrganizationAuthority({
        callerId: 'user-2',
        membership: { roleId: null, status: 'ACTIVE' },
        organization: ACTIVE_ORG,
        role: undefined,
      }),
    ).toBe('NONE')
  })
})

describe('hasAuthority', () => {
  it('ranks OWNER over ADMIN over MEMBER over NONE', () => {
    expect(hasAuthority('OWNER', 'ADMIN')).toBe(true)
    expect(hasAuthority('ADMIN', 'ADMIN')).toBe(true)
    expect(hasAuthority('ADMIN', 'OWNER')).toBe(false)
    expect(hasAuthority('MEMBER', 'ADMIN')).toBe(false)
    expect(hasAuthority('MEMBER', 'MEMBER')).toBe(true)
    expect(hasAuthority('NONE', 'MEMBER')).toBe(false)
  })
})

describe('describeMemberAuthority', () => {
  it('shows the owner as OWNER and an ADMIN-level role as ADMIN', () => {
    expect(describeMemberAuthority('owner-1', 'owner-1', 'ADMIN')).toBe('OWNER')
    expect(describeMemberAuthority('user-2', 'owner-1', 'ADMIN')).toBe('ADMIN')
    expect(describeMemberAuthority('user-2', 'owner-1', 'STANDARD')).toBe('MEMBER')
  })
})
