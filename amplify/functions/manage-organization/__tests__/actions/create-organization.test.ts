import { TransactWriteCommand } from '@aws-sdk/lib-dynamodb'
import { describe, expect, it } from 'vitest'
import { projectConfig } from '../../../../config/project-config'
import { DEFAULT_ROLES } from '../../default-roles'
import {
  conditionFailed,
  documentMock,
  seedUser,
  sentAuditEntries,
  sentItems,
  TABLES,
  useOrganizationHarness,
} from '../organization-harness'

describe('createOrganization', () => {
  const harness = useOrganizationHarness()

  it('creates the organization, its default roles, the owner on the Admin role and the claim, in one transaction', async () => {
    seedUser('founder-1', { organizationId: undefined })
    const result = (await harness.call(
      'createOrganization',
      { name: 'Acme', websiteUrl: 'https://acme.test' },
      'founder-1',
    )) as { organizationId: string }

    const items = sentItems()
    const roles = items
      .filter((item) => item.Put?.TableName === TABLES.role)
      .map((item) => item.Put?.Item)
    const adminRole = roles.find((role) => role?.defaultRoleKey === 'ADMIN')
    const membership = items.find((item) => item.Put?.TableName === TABLES.membership)?.Put?.Item
    const claim = items.find((item) => item.Update?.TableName === TABLES.user)?.Update

    expect(roles).toHaveLength(DEFAULT_ROLES.length)
    expect(membership).toMatchObject({
      roleId: adminRole?.id,
      status: 'ACTIVE',
      userId: 'founder-1',
    })
    expect(claim?.ConditionExpression).toBe(
      'attribute_exists(id) AND attribute_not_exists(organizationId)',
    )
    expect(claim?.ExpressionAttributeValues).toEqual({ ':organizationId': result.organizationId })
    expect(
      items.find((item) => item.Put?.TableName === TABLES.organization)?.Put?.Item,
    ).toMatchObject({
      onboardingProgress: { status: 'NOT_STARTED' },
      securityPolicy: { singleSignOnEnabled: false, twoFactorRequired: false },
      websiteUrl: 'https://acme.test',
    })
    expect(sentAuditEntries()).toMatchObject([{ eventCode: 'ORGANIZATION_CREATED' }])
  })

  it('refuses a user who already belongs to an organization', async () => {
    seedUser('member-1', { organizationId: 'org-elsewhere' })
    await expect(
      harness.refusal('createOrganization', { name: 'Second Co' }, 'member-1'),
    ).resolves.toMatchObject({
      code: 'USER_ALREADY_IN_ORGANIZATION',
    })
    expect(sentItems()).toHaveLength(0)
  })

  it('reports USER_ALREADY_IN_ORGANIZATION when a concurrent call wins the claim', async () => {
    seedUser('founder-1', { organizationId: undefined })
    documentMock.on(TransactWriteCommand).rejects(conditionFailed())
    await expect(
      harness.refusal('createOrganization', { name: 'Acme' }, 'founder-1'),
    ).resolves.toMatchObject({
      code: 'USER_ALREADY_IN_ORGANIZATION',
    })
  })

  it('refuses a caller with no User row yet', async () => {
    await expect(
      harness.refusal('createOrganization', { name: 'Acme' }, 'nobody-1'),
    ).resolves.toMatchObject({
      code: 'USER_NOT_FOUND',
    })
  })

  it('refuses a website that is not an http or https address', async () => {
    seedUser('founder-1', { organizationId: undefined })
    await expect(
      harness.refusal(
        'createOrganization',
        { name: 'Acme', websiteUrl: 'ftp://acme.test' },
        'founder-1',
      ),
    ).resolves.toMatchObject({ code: 'ORGANIZATION_WEBSITE_URL_INVALID' })
  })
  it('creates an unnamed organization when the name is omitted or blank', async () => {
    seedUser('founder-1', { organizationId: undefined })
    await harness.call('createOrganization', { name: '   ' }, 'founder-1')
    const organization = sentItems().find((item) => item.Put?.TableName === TABLES.organization)
      ?.Put?.Item
    expect(organization).not.toHaveProperty('name')
  })
  it('still refuses a reserved name', async () => {
    seedUser('founder-1', { organizationId: undefined })
    await expect(
      harness.refusal('createOrganization', { name: projectConfig.displayName }, 'founder-1'),
    ).resolves.toMatchObject({ code: 'ORGANIZATION_NAME_RESERVED' })
  })
})
