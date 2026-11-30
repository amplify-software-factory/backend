import { describe, expect, it } from 'vitest'
import {
  ORG,
  OWNER,
  seedOrganization,
  sentAuditEntries,
  sentOrganizationUpdate,
  useOrganizationHarness,
} from '../organization-harness'

describe('onboarding status moves', () => {
  const harness = useOrganizationHarness()

  it('completes onboarding with its audit entry', async () => {
    seedOrganization({ onboardingProgress: { status: 'IN_PROGRESS' } })
    await expect(
      harness.call(
        'manageOrganization',
        { action: 'COMPLETE_ONBOARDING', organizationId: ORG },
        OWNER,
      ),
    ).resolves.toMatchObject({ outcome: 'APPLIED' })
    expect(sentOrganizationUpdate()[':onboardingProgress']).toMatchObject({ status: 'COMPLETED' })
    expect(sentAuditEntries()).toMatchObject([{ eventCode: 'ORGANIZATION_ONBOARDING_COMPLETED' }])
  })

  it('is UNCHANGED once onboarding is completed', async () => {
    seedOrganization({ onboardingProgress: { status: 'COMPLETED' } })
    await expect(
      harness.call(
        'manageOrganization',
        { action: 'COMPLETE_ONBOARDING', organizationId: ORG },
        OWNER,
      ),
    ).resolves.toMatchObject({ outcome: 'UNCHANGED' })
  })
})
