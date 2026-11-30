import { describe, expect, it } from 'vitest'
import {
  ADMIN_ROLE,
  OWNER,
  seedOrganization,
  useOrganizationHarness,
  VIEWER_ROLE,
} from '../organization-harness'

describe('organization roles', () => {
  const harness = useOrganizationHarness()

  it('keeps the Admin default role at the ADMIN base level', async () => {
    seedOrganization()
    await expect(
      harness.refusal(
        'updateOrganizationRole',
        { baseLevel: 'STANDARD', roleId: ADMIN_ROLE },
        OWNER,
      ),
    ).resolves.toMatchObject({ code: 'ORGANIZATION_ROLE_PROTECTED' })
  })

  it('renames a role and returns UNCHANGED for a rename to the same name', async () => {
    seedOrganization()
    await expect(
      harness.call('updateOrganizationRole', { name: 'Read only', roleId: VIEWER_ROLE }, OWNER),
    ).resolves.toEqual({ outcome: 'APPLIED', roleId: VIEWER_ROLE })
    await expect(
      harness.call('updateOrganizationRole', { name: 'Viewer', roleId: VIEWER_ROLE }, OWNER),
    ).resolves.toEqual({ outcome: 'UNCHANGED', roleId: VIEWER_ROLE })
  })

  it('answers a stranger with ORGANIZATION_ROLE_NOT_FOUND', async () => {
    seedOrganization()
    await expect(
      harness.refusal(
        'updateOrganizationRole',
        { name: 'Mine', roleId: VIEWER_ROLE },
        'stranger-1',
      ),
    ).resolves.toMatchObject({ code: 'ORGANIZATION_ROLE_NOT_FOUND' })
  })
})
