import { TransactWriteCommand } from '@aws-sdk/lib-dynamodb'
import { describe, expect, it } from 'vitest'
import { ONBOARDING_STEPS } from '../../../../data/enum-values'
import {
  ADMIN_ROLE,
  conditionFailed,
  documentMock,
  ORG,
  OWNER,
  seedMember,
  seedOrganization,
  sentAuditEntries,
  sentItems,
  sentOrganizationUpdate,
  TABLES,
  useOrganizationHarness,
} from '../organization-harness'

const [FIRST_STEP] = ONBOARDING_STEPS

describe('updateOrganization', () => {
  const harness = useOrganizationHarness()

  it('saves an onboarding step with the update audit entry, in one transaction', async () => {
    seedOrganization({ onboardingProgress: { status: 'NOT_STARTED' } })
    await expect(
      harness.call(
        'updateOrganization',
        { onboardingStep: FIRST_STEP, organizationId: ORG, websiteUrl: 'https://acme.test' },
        OWNER,
      ),
    ).resolves.toMatchObject({ organizationId: ORG, outcome: 'APPLIED' })
    expect(sentOrganizationUpdate()).toMatchObject({
      ':onboardingProgress': { furthestStep: FIRST_STEP, status: 'IN_PROGRESS' },
      ':websiteUrl': 'https://acme.test',
    })
    expect(sentAuditEntries()).toMatchObject([{ eventCode: 'ORGANIZATION_UPDATED' }])
    expect(
      sentItems().every(
        (item) => item.Update === undefined || item.Update.TableName !== TABLES.user,
      ),
    ).toBe(true)
  })

  it('edits a field outside onboarding without touching onboarding progress', async () => {
    seedOrganization({ onboardingProgress: { status: 'SKIPPED' } })
    await harness.call('updateOrganization', { name: 'Acme GmbH', organizationId: ORG }, OWNER)
    expect(sentOrganizationUpdate()).not.toHaveProperty(':onboardingProgress')
    expect(sentOrganizationUpdate()).toMatchObject({ ':name': 'Acme GmbH' })
  })

  it('clears the website on an empty string', async () => {
    seedOrganization({ websiteUrl: 'https://acme.test' })
    await harness.call('updateOrganization', { organizationId: ORG, websiteUrl: '' }, OWNER)
    expect(sentOrganizationUpdate()[':websiteUrl']).toBeNull()
  })

  it('leaves every null argument unchanged, as AppSync sends an unset variable as null', async () => {
    seedOrganization({ websiteUrl: 'https://acme.test' })
    await harness.call(
      'updateOrganization',
      {
        autoSignOutMinutes: null,
        name: 'Acme 2',
        onboardingStep: null,
        organizationId: ORG,
        twoFactorRequired: null,
        websiteUrl: null,
      },
      OWNER,
    )
    const written = Object.keys(sentOrganizationUpdate())
    expect(written).toContain(':name')
    expect(written).not.toContain(':websiteUrl')
    expect(written).not.toContain(':securityPolicy')
    expect(written).not.toContain(':onboardingProgress')
  })

  it('clears the auto sign-out window on 0', async () => {
    seedOrganization({
      securityPolicy: {
        autoSignOutMinutes: 30,
        singleSignOnEnabled: false,
        twoFactorRequired: false,
      },
    })
    await harness.call('updateOrganization', { autoSignOutMinutes: 0, organizationId: ORG }, OWNER)
    expect(sentOrganizationUpdate()[':securityPolicy']).toMatchObject({ autoSignOutMinutes: null })
  })

  it('writes the security policy with its own audit entry', async () => {
    seedOrganization({ securityPolicy: { singleSignOnEnabled: false, twoFactorRequired: false } })
    await harness.call(
      'updateOrganization',
      { autoSignOutMinutes: 30, name: 'Acme 2', organizationId: ORG, twoFactorRequired: true },
      OWNER,
    )
    expect(sentOrganizationUpdate()[':securityPolicy']).toEqual({
      autoSignOutMinutes: 30,
      singleSignOnEnabled: false,
      twoFactorRequired: true,
    })
    expect(sentAuditEntries().map((entry) => entry.eventCode)).toEqual([
      'ORGANIZATION_UPDATED',
      'ORGANIZATION_SECURITY_POLICY_CHANGED',
    ])
  })

  it('refuses single sign-on, which has no identity-provider integration behind it yet', async () => {
    seedOrganization()
    await expect(
      harness.refusal(
        'updateOrganization',
        { organizationId: ORG, singleSignOnEnabled: true },
        OWNER,
      ),
    ).resolves.toMatchObject({ code: 'ORGANIZATION_SINGLE_SIGN_ON_NOT_AVAILABLE' })
  })

  it('returns UNCHANGED and writes nothing when every value already matches', async () => {
    seedOrganization()
    await expect(
      harness.call('updateOrganization', { name: 'Acme', organizationId: ORG }, OWNER),
    ).resolves.toMatchObject({ outcome: 'UNCHANGED' })
    expect(sentItems()).toHaveLength(0)
  })

  it('lets an admin save', async () => {
    seedOrganization()
    seedMember('admin-1', ADMIN_ROLE)
    await expect(
      harness.call('updateOrganization', { name: 'Acme 2', organizationId: ORG }, 'admin-1'),
    ).resolves.toMatchObject({ outcome: 'APPLIED' })
  })

  it('refuses a website that is not an http or https address', async () => {
    seedOrganization()
    await expect(
      harness.refusal(
        'updateOrganization',
        { organizationId: ORG, websiteUrl: 'acme dot test' },
        OWNER,
      ),
    ).resolves.toMatchObject({ code: 'ORGANIZATION_WEBSITE_URL_INVALID' })
  })

  it('reports ORGANIZATION_NOT_ACTIVE when the organization is deactivated mid-save', async () => {
    seedOrganization()
    documentMock.on(TransactWriteCommand).rejects(conditionFailed())
    await expect(
      harness.refusal('updateOrganization', { name: 'Acme 2', organizationId: ORG }, OWNER),
    ).resolves.toMatchObject({ code: 'ORGANIZATION_NOT_ACTIVE' })
  })
  it('names an organization that was created unnamed', async () => {
    seedOrganization({ name: undefined })
    await harness.call('updateOrganization', { name: 'Acme GmbH', organizationId: ORG }, OWNER)
    expect(sentOrganizationUpdate()).toMatchObject({ ':name': 'Acme GmbH' })
  })
})
