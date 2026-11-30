import { describe, expect, it } from 'vitest'

import {
  cognito,
  ORG,
  OWNER,
  seedMember,
  seedOrganization,
  useOrganizationHarness,
  VIEWER_ROLE,
} from '../organization-harness'

const MEMBER = 'member-1'

function memberAction(action: string, extra: Record<string, unknown> = {}) {
  return { action, organizationId: ORG, userId: MEMBER, ...extra }
}

describe('manageOrganizationMember', () => {
  const harness = useOrganizationHarness()

  it('re-enables a suspended member on UNSUSPEND', async () => {
    seedOrganization()
    seedMember(MEMBER, VIEWER_ROLE, 'SUSPENDED')
    await harness.call('manageOrganizationMember', memberAction('UNSUSPEND'), OWNER)
    expect(cognito.setSignInEnabled).toHaveBeenCalledWith(`${MEMBER}@example.com`, true)
  })
})
