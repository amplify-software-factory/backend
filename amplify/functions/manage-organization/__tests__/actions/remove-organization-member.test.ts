import { TransactWriteCommand } from '@aws-sdk/lib-dynamodb'
import { describe, expect, it } from 'vitest'

import {
  cognito,
  conditionFailed,
  documentMock,
  ORG,
  OWNER,
  seedMember,
  seedOrganization,
  sentAuditEntries,
  sentItems,
  TABLES,
  useOrganizationHarness,
  VIEWER_ROLE,
} from '../organization-harness'

const MEMBER = 'member-1'

function memberAction(action: string, extra: Record<string, unknown> = {}) {
  return { action, organizationId: ORG, userId: MEMBER, ...extra }
}

describe('manageOrganizationMember', () => {
  const harness = useOrganizationHarness()

  it('removes a member and releases their organization in one transaction, then signs them out and leaves the account free', async () => {
    seedOrganization()
    seedMember(MEMBER, VIEWER_ROLE)
    await expect(
      harness.call('manageOrganizationMember', memberAction('REMOVE'), OWNER),
    ).resolves.toEqual({
      action: 'REMOVE',
      membershipStatus: 'REMOVED',
      organizationId: ORG,
      outcome: 'APPLIED',
      roleId: VIEWER_ROLE,
      userId: MEMBER,
    })
    const release = sentItems().find((item) => item.Update?.TableName === TABLES.user)?.Update
    expect(release?.UpdateExpression).toBe('REMOVE #organizationId')
    expect(sentAuditEntries()).toMatchObject([{ eventCode: 'ORGANIZATION_MEMBERSHIP_REMOVED' }])
    expect(cognito.setSignInEnabled).toHaveBeenCalledWith(`${MEMBER}@example.com`, true)
    expect(cognito.signOutEverywhere).toHaveBeenCalled()
  })

  it('does not touch Cognito when the transaction is refused', async () => {
    seedOrganization()
    seedMember(MEMBER, VIEWER_ROLE)
    documentMock.on(TransactWriteCommand).rejects(conditionFailed())
    await expect(
      harness.refusal('manageOrganizationMember', memberAction('REMOVE'), OWNER),
    ).resolves.toMatchObject({
      code: 'ORGANIZATION_MEMBERSHIP_CHANGED',
    })
    expect(cognito.setSignInEnabled).not.toHaveBeenCalled()
  })
})
