import { describe, expect, it } from 'vitest'
import { ROLE_FEATURES } from '../../../../data/enum-values'
import {
  ORG,
  OWNER,
  seedOrganization,
  sentAuditEntries,
  sentItems,
  TABLES,
  useOrganizationHarness,
} from '../organization-harness'

const FULL_GRID = ROLE_FEATURES.map((feature) => ({ feature, level: 'VIEW' }))

describe('organization roles', () => {
  const harness = useOrganizationHarness()

  it('creates a custom role with its audit entry in one transaction', async () => {
    seedOrganization()
    await harness.call(
      'createOrganizationRole',
      { baseLevel: 'STANDARD', featureAccess: FULL_GRID, name: 'Sales', organizationId: ORG },
      OWNER,
    )
    expect(
      sentItems().find((item) => item.Put?.TableName === TABLES.role)?.Put?.Item,
    ).toMatchObject({
      defaultRoleKey: null,
      name: 'Sales',
    })
    expect(sentAuditEntries()).toMatchObject([
      { eventCode: 'ORGANIZATION_ROLE_CREATED', targetRecordType: 'OrganizationRole' },
    ])
  })

  it('refuses a grid that lists a feature twice or leaves one out', async () => {
    seedOrganization()
    await expect(
      harness.refusal(
        'createOrganizationRole',
        {
          baseLevel: 'STANDARD',
          featureAccess: FULL_GRID.slice(1),
          name: 'Sales',
          organizationId: ORG,
        },
        OWNER,
      ),
    ).resolves.toMatchObject({ code: 'ORGANIZATION_ROLE_FEATURE_ACCESS_INVALID' })
  })

  it('refuses a role name longer than the limit', async () => {
    seedOrganization()
    await expect(
      harness.refusal(
        'createOrganizationRole',
        {
          baseLevel: 'STANDARD',
          featureAccess: FULL_GRID,
          name: 'x'.repeat(61),
          organizationId: ORG,
        },
        OWNER,
      ),
    ).resolves.toMatchObject({ code: 'ORGANIZATION_ROLE_NAME_TOO_LONG' })
  })
})
