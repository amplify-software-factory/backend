import { describe, expect, it } from 'vitest'

import {
  ADMIN_ROLE,
  ORG,
  OWNER,
  seedMember,
  seedOrganization,
  sentAuditEntries,
  useOrganizationHarness,
  VIEWER_ROLE,
} from '../organization-harness'

const MEMBER = 'member-1'

function memberAction(action: string, extra: Record<string, unknown> = {}) {
  return { action, organizationId: ORG, userId: MEMBER, ...extra }
}

describe('manageOrganizationMember', () => {
  const harness = useOrganizationHarness()

  it('changes a role with its audit entry, and refuses a missing role id', async () => {
    seedOrganization()
    seedMember(MEMBER, VIEWER_ROLE)
    await expect(
      harness.call(
        'manageOrganizationMember',
        memberAction('CHANGE_ROLE', { roleId: ADMIN_ROLE }),
        OWNER,
      ),
    ).resolves.toMatchObject({ outcome: 'APPLIED', roleId: ADMIN_ROLE })
    expect(sentAuditEntries()).toMatchObject([
      {
        eventCode: 'ORGANIZATION_MEMBERSHIP_ROLE_CHANGED',
        newValue: ADMIN_ROLE,
        previousValue: VIEWER_ROLE,
      },
    ])
    await expect(
      harness.refusal('manageOrganizationMember', memberAction('CHANGE_ROLE'), OWNER),
    ).resolves.toMatchObject({ code: 'ARGUMENT_REQUIRED' })
  })
})
