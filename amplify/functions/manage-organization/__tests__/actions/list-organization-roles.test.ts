import { describe, expect, it } from 'vitest'
import {
  ADMIN_ROLE,
  ORG,
  OWNER,
  seedMember,
  seedOrganization,
  useOrganizationHarness,
  VIEWER_ROLE,
} from '../organization-harness'

describe('organization roles', () => {
  const harness = useOrganizationHarness()

  it('lists the roles with their active member counts, the owner counted on Admin', async () => {
    seedOrganization()
    seedMember('viewer-1', VIEWER_ROLE)
    seedMember('viewer-2', VIEWER_ROLE, 'INVITED')
    const roles = (await harness.call('listOrganizationRoles', { organizationId: ORG }, OWNER)) as {
      id: string
      memberCount: number
    }[]
    expect(Object.fromEntries(roles.map((role) => [role.id, role.memberCount]))).toEqual({
      [ADMIN_ROLE]: 1,
      [VIEWER_ROLE]: 1,
    })
  })
})
