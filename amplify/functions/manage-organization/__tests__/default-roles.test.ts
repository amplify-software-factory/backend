/**
 * The default roles, checked against the two tables in `spec-organization-and-roles.md`.
 */
import { describe, expect, it } from 'vitest'
import { APPROVAL_ABILITIES, ROLE_FEATURES } from '../../../data/enum-values'
import { DEFAULT_ROLES } from '../default-roles'

const byKey = (defaultRoleKey: string) => {
  const role = DEFAULT_ROLES.find((candidate) => candidate.defaultRoleKey === defaultRoleKey)
  if (!role) {
    throw new Error(`no default role ${defaultRoleKey}`)
  }
  return role
}

const levelOf = (defaultRoleKey: string, feature: string) =>
  byKey(defaultRoleKey).featureAccess.find((grant) => grant.feature === feature)?.level

describe('DEFAULT_ROLES', () => {
  it('starts with Admin and Manager, ends with Viewer, and has distinct keys', () => {
    const keys = DEFAULT_ROLES.map((role) => role.defaultRoleKey)
    expect(keys.slice(0, 2)).toEqual(['ADMIN', 'MANAGER'])
    expect(keys.at(-1)).toBe('VIEWER')
    expect(new Set(keys).size).toBe(keys.length)
  })

  it('gives every role every feature exactly once, in ROLE_FEATURES order', () => {
    for (const role of DEFAULT_ROLES) {
      const features = role.featureAccess.map((grant) => grant.feature)
      expect(features, role.name).toEqual([...ROLE_FEATURES])
    }
  })

  it('gives Admin edit on every feature, every approval ability and the Buy credits capability', () => {
    for (const grant of byKey('ADMIN').featureAccess) {
      expect(grant.level, grant.feature).toBe('EDIT')
    }
    expect([...byKey('ADMIN').approvalAbilities].sort()).toEqual([...APPROVAL_ABILITIES].sort())
    expect(byKey('ADMIN').capabilities).toEqual(['BUY_CREDITS'])
    expect(byKey('ADMIN').baseLevel).toBe('ADMIN')
  })

  it('gives Viewer no billing, no team management, no approvals and no capabilities', () => {
    expect(levelOf('VIEWER', 'BILLING_AND_PLANS')).toBe('NO_ACCESS')
    expect(levelOf('VIEWER', 'TEAM_AND_ACCESS')).toBe('NO_ACCESS')
    expect(byKey('VIEWER').approvalAbilities).toEqual([])
    expect(byKey('VIEWER').capabilities).toEqual([])
  })

  it('gives Manager the Buy credits capability, but no member management', () => {
    expect(byKey('MANAGER').capabilities).toEqual(['BUY_CREDITS'])
    expect(byKey('MANAGER').approvalAbilities).not.toContain('MANAGE_MEMBERS')
    expect(levelOf('MANAGER', 'TEAM_AND_ACCESS')).toBe('VIEW')
  })
})
