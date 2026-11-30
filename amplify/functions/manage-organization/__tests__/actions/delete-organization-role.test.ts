import { describe, expect, it } from 'vitest'
import {
  ADMIN_ROLE,
  OWNER,
  seedMember,
  seedOrganization,
  seedRole,
  sentAuditEntries,
  useOrganizationHarness,
  VIEWER_ROLE,
} from '../organization-harness'

describe('organization roles', () => {
  const harness = useOrganizationHarness()

  it('refuses to delete the Admin role, or a role a member holds, and deletes an unused one', async () => {
    seedOrganization()
    seedRole('role-unused', 'STANDARD')
    seedMember('viewer-1', VIEWER_ROLE)
    const deleteRole = (roleId: string) => ({ action: 'DELETE', roleId })
    await expect(
      harness.refusal('manageOrganizationRole', deleteRole(ADMIN_ROLE), OWNER),
    ).resolves.toMatchObject({
      code: 'ORGANIZATION_ROLE_PROTECTED',
    })
    await expect(
      harness.refusal('manageOrganizationRole', deleteRole(VIEWER_ROLE), OWNER),
    ).resolves.toMatchObject({
      code: 'ORGANIZATION_ROLE_IN_USE',
    })
    await expect(
      harness.call('manageOrganizationRole', deleteRole('role-unused'), OWNER),
    ).resolves.toMatchObject({
      action: 'DELETE',
      outcome: 'APPLIED',
    })
    expect(sentAuditEntries()).toMatchObject([{ eventCode: 'ORGANIZATION_ROLE_DELETED' }])
  })
})
