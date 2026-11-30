import { describe, expect, it } from 'vitest'

import {
  cognito,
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

  it('still reports the change when the Cognito call fails after the commit', async () => {
    seedOrganization()
    seedMember(MEMBER, VIEWER_ROLE)
    cognito.setSignInEnabled.mockRejectedValue(new Error('throttled'))
    await expect(
      harness.call('manageOrganizationMember', memberAction('SUSPEND'), OWNER),
    ).resolves.toMatchObject({
      membershipStatus: 'SUSPENDED',
      outcome: 'APPLIED',
    })
    expect(sentAuditEntries()).toMatchObject([{ eventCode: 'ORGANIZATION_MEMBERSHIP_SUSPENDED' }])
  })

  it('answers ORGANIZATION_MEMBERSHIP_NOT_FOUND for a person outside the organization', async () => {
    seedOrganization()
    await expect(
      harness.refusal('manageOrganizationMember', memberAction('SUSPEND'), OWNER),
    ).resolves.toMatchObject({
      code: 'ORGANIZATION_MEMBERSHIP_NOT_FOUND',
    })
  })
})
