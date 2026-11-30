import { describe, expect, it } from 'vitest'
import {
  given,
  ORG,
  OWNER,
  seedMember,
  seedOrganization,
  TABLES,
  useOrganizationHarness,
  VIEWER_ROLE,
} from '../organization-harness'

describe('listOrganizationMembers', () => {
  const harness = useOrganizationHarness()

  it('shows the owner every member with emails and authority, and a member only active members', async () => {
    seedOrganization()
    seedMember('viewer-1', VIEWER_ROLE)
    seedMember('invited-1', VIEWER_ROLE, 'INVITED')
    const forOwner = (await harness.call(
      'listOrganizationMembers',
      { organizationId: ORG },
      OWNER,
    )) as Record<string, unknown>[]
    expect(forOwner).toHaveLength(3)
    expect(forOwner.find((member) => member.userId === OWNER)).toMatchObject({
      authority: 'OWNER',
      email: `${OWNER}@example.com`,
      roleName: 'Admin',
    })
    const forMember = (await harness.call(
      'listOrganizationMembers',
      { organizationId: ORG },
      'viewer-1',
    )) as Record<string, unknown>[]
    expect(forMember.map((member) => member.userId).sort()).toEqual([OWNER, 'viewer-1'])
    expect(forMember.every((member) => member.email === null)).toBe(true)
  })

  it('still lists an organization that two invitations at once took one row past the limit', async () => {
    seedOrganization()
    for (let index = 0; index < 200; index += 1) {
      given(TABLES.membership, `${ORG}#gone-${index}`, {
        organizationId: ORG,
        roleId: VIEWER_ROLE,
        status: 'REMOVED',
        userId: `gone-${index}`,
      })
    }
    await expect(
      harness.call('listOrganizationMembers', { organizationId: ORG }, OWNER),
    ).resolves.toEqual(expect.any(Array))
  })
})
