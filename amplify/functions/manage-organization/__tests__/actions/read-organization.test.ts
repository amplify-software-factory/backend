import { describe, expect, it } from 'vitest'
import {
  ADMIN_ROLE,
  given,
  ORG,
  OWNER,
  seedMember,
  seedOrganization,
  seedUser,
  TABLES,
  useOrganizationHarness,
  VIEWER_ROLE,
} from '../organization-harness'

interface OrganizationViewResult extends Record<string, unknown> {
  callerAccess: Record<string, unknown> & { featureAccess: { level: string }[] }
}

function readView(result: unknown): OrganizationViewResult {
  return result as OrganizationViewResult
}

const PROFILE = {
  dataResidencyRegion: 'eu-central',
  onboardingProgress: { status: 'IN_PROGRESS' },
}

describe('readOrganization', () => {
  const harness = useOrganizationHarness()

  it("reads the caller's own organization when no id is given, and null for a user with none", async () => {
    seedOrganization()
    await expect(harness.call('readOrganization', {}, OWNER)).resolves.toMatchObject({
      organizationId: ORG,
    })
    seedUser('loner-1', { organizationId: undefined })
    await expect(harness.call('readOrganization', {}, 'loner-1')).resolves.toBeNull()
  })

  it('gives the owner every grant and the fields only owners and admins see', async () => {
    seedOrganization(PROFILE)
    const view = readView(await harness.call('readOrganization', { organizationId: ORG }, OWNER))
    expect(view.callerAccess).toMatchObject({
      authority: 'OWNER',
      capabilities: ['BUY_CREDITS'],
      roleName: 'Admin',
    })
    expect(view.callerAccess.featureAccess.every((grant) => grant.level === 'EDIT')).toBe(true)
    expect(view).toMatchObject(PROFILE)
  })

  it("gives a plain member their role's grants and nulls for the owner and admin fields", async () => {
    seedOrganization(PROFILE)
    given(TABLES.role, VIEWER_ROLE, {
      approvalAbilities: [],
      baseLevel: 'RESTRICTED',
      capabilities: [],
      featureAccess: [{ feature: 'TEAM_AND_ACCESS', level: 'VIEW' }],
      name: 'Viewer',
      organizationId: ORG,
    })
    seedMember('viewer-1', VIEWER_ROLE)
    const view = readView(
      await harness.call('readOrganization', { organizationId: ORG }, 'viewer-1'),
    )
    expect(view.callerAccess).toMatchObject({
      authority: 'MEMBER',
      featureAccess: [{ feature: 'TEAM_AND_ACCESS', level: 'VIEW' }],
    })
    expect(view).toMatchObject({ dataResidencyRegion: null, onboardingProgress: null })
  })

  it('shows a suspended member where they stand, with no grants', async () => {
    seedOrganization()
    seedMember('admin-1', ADMIN_ROLE, 'SUSPENDED')
    const view = readView(
      await harness.call('readOrganization', { organizationId: ORG }, 'admin-1'),
    )
    expect(view.callerAccess).toMatchObject({
      authority: null,
      capabilities: [],
      featureAccess: [],
      membershipStatus: 'SUSPENDED',
      roleName: 'Admin',
    })
  })

  it('answers ORGANIZATION_NOT_FOUND for an organization the caller is not in', async () => {
    seedOrganization()
    await expect(
      harness.refusal('readOrganization', { organizationId: ORG }, 'stranger-1'),
    ).resolves.toMatchObject({
      code: 'ORGANIZATION_NOT_FOUND',
    })
  })
})
