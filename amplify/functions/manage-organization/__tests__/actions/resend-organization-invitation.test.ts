import { describe, expect, it } from 'vitest'

import {
  cognito,
  ORG,
  OWNER,
  seedMember,
  seedOrganization,
  sentAuditEntries,
  useOrganizationHarness,
  VIEWER_ROLE,
} from '../organization-harness'

const MEMBER = 'member-1'

function memberAction(action: string, extra: Record<string, unknown> = {}) {
  return { action, organizationId: ORG, userId: MEMBER, ...extra }
}

// The fixtures' organization and inviter, as the invitation email names them.
const INVITATION_EMAIL = expect.objectContaining({
  locale: expect.stringMatching(/^(en|zh-Hans)$/),
  organizationName: expect.any(String),
})

describe('manageOrganizationMember', () => {
  const harness = useOrganizationHarness()

  it('resends the invitation to a member who still waits for a first password', async () => {
    seedOrganization()
    seedMember(MEMBER, VIEWER_ROLE, 'INVITED')
    cognito.getCognitoAccount.mockResolvedValue({ status: 'FORCE_CHANGE_PASSWORD', sub: MEMBER })
    await harness.call('manageOrganizationMember', memberAction('RESEND_INVITATION'), OWNER)
    expect(cognito.setSignInEnabled).toHaveBeenCalledWith(`${MEMBER}@example.com`, true)
    expect(cognito.resendInvitation).toHaveBeenCalledWith(`${MEMBER}@example.com`, INVITATION_EMAIL)
    expect(sentAuditEntries()).toMatchObject([
      { eventCode: 'ORGANIZATION_MEMBERSHIP_INVITATION_RESENT' },
    ])
  })

  it('restarts the invitation, not a plain resend, for a reinstated member', async () => {
    seedOrganization()
    seedMember(MEMBER, VIEWER_ROLE, 'INVITED')
    cognito.getCognitoAccount.mockResolvedValue({ status: 'CONFIRMED', sub: MEMBER })
    await harness.call('manageOrganizationMember', memberAction('RESEND_INVITATION'), OWNER)
    expect(cognito.restartInvitation).toHaveBeenCalledWith(
      `${MEMBER}@example.com`,
      INVITATION_EMAIL,
    )
    expect(cognito.resendInvitation).not.toHaveBeenCalled()
  })

  it('refuses to resend to an active member', async () => {
    seedOrganization()
    seedMember(MEMBER, VIEWER_ROLE)
    await expect(
      harness.refusal('manageOrganizationMember', memberAction('RESEND_INVITATION'), OWNER),
    ).resolves.toMatchObject({ code: 'ORGANIZATION_MEMBERSHIP_NOT_INVITED' })
  })
})
