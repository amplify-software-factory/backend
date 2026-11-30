import { describe, expect, it } from 'vitest'
import {
  cognito,
  given,
  ORG,
  OWNER,
  seedMember,
  seedOrganization,
  sentTransactions,
  TABLES,
  useOrganizationHarness,
  VIEWER_ROLE,
} from '../organization-harness'

describe('DELETE', () => {
  const harness = useOrganizationHarness()

  it('sets DELETED, then removes every live membership and releases each user, the owner last', async () => {
    seedOrganization()
    seedMember('member-1', VIEWER_ROLE)
    given(TABLES.membership, `${ORG}#gone-1`, {
      organizationId: ORG,
      roleId: VIEWER_ROLE,
      status: 'REMOVED',
      userId: 'gone-1',
    })
    await harness.call('manageOrganization', { action: 'DELETE', organizationId: ORG }, OWNER)
    const [statusChange, removals] = sentTransactions()
    expect(statusChange?.[0]?.Update?.ExpressionAttributeValues).toMatchObject({
      ':status': 'DELETED',
    })
    const removedKeys = (removals ?? [])
      .filter((item) => item.Update?.TableName === TABLES.membership)
      .map((item) => item.Update?.Key?.id)
    expect(removedKeys).toEqual([`${ORG}#member-1`, `${ORG}#${OWNER}`])
    const releasedUsers = (removals ?? [])
      .filter((item) => item.Update?.TableName === TABLES.user)
      .map((item) => item.Update?.Key?.id)
    expect(releasedUsers).toEqual(['member-1', OWNER])
  })

  it('enables sign-in again for a suspended member, so their account is free', async () => {
    seedOrganization()
    seedMember('member-1', VIEWER_ROLE, 'SUSPENDED')
    seedMember('member-2', VIEWER_ROLE)
    await harness.call('manageOrganization', { action: 'DELETE', organizationId: ORG }, OWNER)
    expect(cognito.setSignInEnabled).toHaveBeenCalledTimes(1)
    expect(cognito.setSignInEnabled).toHaveBeenCalledWith('member-1@example.com', true)
  })

  it('finishes ending the memberships when a retry finds the organization already DELETED', async () => {
    seedOrganization({ status: 'DELETED' })
    seedMember('member-1', VIEWER_ROLE)
    await expect(
      harness.call('manageOrganization', { action: 'DELETE', organizationId: ORG }, OWNER),
    ).resolves.toMatchObject({ outcome: 'UNCHANGED' })
    expect(sentTransactions()).toHaveLength(1)
  })
})
