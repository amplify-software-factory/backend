import { describe, expect, it } from 'vitest'
import {
  ADMIN_ROLE,
  ORG,
  OWNER,
  seedMember,
  seedOrganization,
  sentAuditEntries,
  sentItems,
  sentTransactions,
  TABLES,
  useOrganizationHarness,
  VIEWER_ROLE,
} from '../organization-harness'

describe('TRANSFER_OWNERSHIP', () => {
  const harness = useOrganizationHarness()

  it('moves ownerUserId only, checking the new owner is still active', async () => {
    seedOrganization()
    seedMember('next-1', VIEWER_ROLE)
    await harness.call(
      'manageOrganization',
      { action: 'TRANSFER_OWNERSHIP', newOwnerUserId: 'next-1', organizationId: ORG },
      OWNER,
    )
    const [transaction] = sentTransactions()
    expect(transaction?.[0]?.Update?.ExpressionAttributeValues).toMatchObject({
      ':fromOwner': OWNER,
      ':toOwner': 'next-1',
    })
    expect(transaction?.[1]?.ConditionCheck?.Key).toEqual({ id: `${ORG}#next-1` })
    expect(sentItems().filter((item) => item.Update?.TableName === TABLES.membership)).toHaveLength(
      0,
    )
    expect(sentAuditEntries()).toMatchObject([{ eventCode: 'ORGANIZATION_OWNERSHIP_TRANSFERRED' }])
  })

  it('puts a former owner who held another role back on the Admin role', async () => {
    seedOrganization()
    seedMember(OWNER, VIEWER_ROLE)
    seedMember('next-1', ADMIN_ROLE)
    await harness.call(
      'manageOrganization',
      { action: 'TRANSFER_OWNERSHIP', newOwnerUserId: 'next-1', organizationId: ORG },
      OWNER,
    )
    const roleUpdate = sentItems().find(
      (item) => item.Update?.TableName === TABLES.membership,
    )?.Update
    expect(roleUpdate?.Key).toEqual({ id: `${ORG}#${OWNER}` })
    expect(roleUpdate?.ExpressionAttributeValues).toMatchObject({ ':roleId': ADMIN_ROLE })
  })

  it('refuses a new owner who is not an active member', async () => {
    seedOrganization()
    seedMember('next-1', VIEWER_ROLE, 'SUSPENDED')
    await expect(
      harness.refusal(
        'manageOrganization',
        { action: 'TRANSFER_OWNERSHIP', newOwnerUserId: 'next-1', organizationId: ORG },
        OWNER,
      ),
    ).resolves.toMatchObject({ code: 'ORGANIZATION_MEMBERSHIP_NOT_ACTIVE' })
  })
})
