import { describe, expect, it } from 'vitest'
import {
  ORG,
  OWNER,
  seedOrganization,
  sentAuditEntries,
  sentItems,
  TABLES,
  useOrganizationHarness,
} from '../organization-harness'

describe('onboarding status moves', () => {
  const harness = useOrganizationHarness()

  it('marks onboarding skipped with its audit entry in the same transaction', async () => {
    seedOrganization({ onboardingProgress: { status: 'IN_PROGRESS' } })
    await harness.call(
      'manageOrganization',
      { action: 'SKIP_ONBOARDING', organizationId: ORG },
      OWNER,
    )
    const update = sentItems().find(
      (item) => item.Update?.TableName === TABLES.organization,
    )?.Update
    expect(update?.ExpressionAttributeValues?.[':onboardingProgress']).toMatchObject({
      lastSkippedAt: expect.any(String),
      status: 'SKIPPED',
    })
    expect(sentAuditEntries()).toMatchObject([{ eventCode: 'ORGANIZATION_ONBOARDING_SKIPPED' }])
  })

  it('leaves a completed onboarding alone when it is skipped', async () => {
    seedOrganization({ onboardingProgress: { status: 'COMPLETED' } })
    await expect(
      harness.call('manageOrganization', { action: 'SKIP_ONBOARDING', organizationId: ORG }, OWNER),
    ).resolves.toMatchObject({ outcome: 'UNCHANGED' })
    expect(sentItems()).toHaveLength(0)
  })
})
