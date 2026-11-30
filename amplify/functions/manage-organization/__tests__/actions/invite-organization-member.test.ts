import { TransactWriteCommand } from '@aws-sdk/lib-dynamodb'
import { describe, expect, it } from 'vitest'

import {
  cognito,
  conditionFailed,
  documentMock,
  given,
  ORG,
  OWNER,
  seedOrganization,
  seedUser,
  sentAuditEntries,
  sentItems,
  TABLES,
  useOrganizationHarness,
  VIEWER_ROLE,
} from '../organization-harness'

const INVITE = {
  action: 'INVITE_MEMBER',
  email: 'Wei@Example.com',
  fullName: 'Li Wei',
  organizationId: ORG,
  roleId: VIEWER_ROLE,
}

function usernameExists(): Error {
  const error = new Error('exists')
  error.name = 'UsernameExistsException'
  return error
}

// The fixtures' organization and inviter, as the invitation email names them.
const INVITATION_EMAIL = expect.objectContaining({
  locale: expect.stringMatching(/^(en|zh-Hans)$/),
  organizationName: expect.any(String),
})

describe('INVITE_MEMBER', () => {
  const harness = useOrganizationHarness()

  it('creates the account, then the User row pointing at the organization and the INVITED membership', async () => {
    seedOrganization()
    cognito.createInvitedAccount.mockResolvedValue('new-1')
    await expect(harness.call('manageOrganization', INVITE, OWNER)).resolves.toMatchObject({
      membershipStatus: 'INVITED',
      outcome: 'APPLIED',
    })
    expect(cognito.createInvitedAccount).toHaveBeenCalledWith(
      'wei@example.com',
      'Li Wei',
      INVITATION_EMAIL,
    )
    const user = sentItems().find((item) => item.Put?.TableName === TABLES.user)?.Put
    expect(user?.ConditionExpression).toBe('attribute_not_exists(id)')
    expect(user?.Item).toMatchObject({ email: 'wei@example.com', id: 'new-1', organizationId: ORG })
    expect(
      sentItems().find((item) => item.Put?.TableName === TABLES.membership)?.Put?.Item,
    ).toMatchObject({
      invitedByUserId: OWNER,
      roleId: VIEWER_ROLE,
      status: 'INVITED',
    })
    expect(sentAuditEntries()).toMatchObject([{ eventCode: 'ORGANIZATION_MEMBERSHIP_INVITED' }])
  })

  it('reinstates a removed member: claims the organization again and moves the row back to INVITED', async () => {
    seedOrganization()
    seedUser('back-1', { organizationId: undefined })
    given(TABLES.membership, `${ORG}#back-1`, {
      organizationId: ORG,
      roleId: VIEWER_ROLE,
      status: 'REMOVED',
      userId: 'back-1',
    })
    cognito.createInvitedAccount.mockRejectedValue(usernameExists())
    cognito.getCognitoAccount.mockResolvedValue({ status: 'CONFIRMED', sub: 'back-1' })
    await harness.call('manageOrganization', INVITE, OWNER)
    expect(cognito.setSignInEnabled).toHaveBeenCalledWith('wei@example.com', true)
    expect(cognito.restartInvitation).toHaveBeenCalledWith('wei@example.com', INVITATION_EMAIL)
    const reinstated = sentItems().find(
      (item) => item.Update?.TableName === TABLES.membership,
    )?.Update
    expect(reinstated?.UpdateExpression?.match(/#updatedAt =/g)).toHaveLength(1)
    const claim = sentItems().find((item) => item.Update?.TableName === TABLES.user)?.Update
    expect(claim?.ConditionExpression).toBe(
      'attribute_exists(id) AND attribute_not_exists(organizationId)',
    )
  })

  it('invites a free account (no organization): claims it and creates the INVITED membership', async () => {
    seedOrganization()
    seedUser('free-1', { organizationId: undefined, status: 'ACTIVE' })
    cognito.createInvitedAccount.mockRejectedValue(usernameExists())
    cognito.getCognitoAccount.mockResolvedValue({ status: 'CONFIRMED', sub: 'free-1' })
    await harness.call('manageOrganization', INVITE, OWNER)
    expect(cognito.setSignInEnabled).toHaveBeenCalledWith('wei@example.com', true)
    expect(cognito.restartInvitation).toHaveBeenCalledWith('wei@example.com', INVITATION_EMAIL)
    const membership = sentItems().find((item) => item.Put?.TableName === TABLES.membership)?.Put
    expect(membership?.Item).toMatchObject({ status: 'INVITED', userId: 'free-1' })
    const claim = sentItems().find((item) => item.Update?.TableName === TABLES.user)?.Update
    expect(claim?.ConditionExpression).toBe(
      'attribute_exists(id) AND attribute_not_exists(organizationId)',
    )
  })

  it('leaves a free account untouched when another organization claims it first', async () => {
    seedOrganization()
    seedUser('free-1', { organizationId: undefined, status: 'ACTIVE' })
    cognito.createInvitedAccount.mockRejectedValue(usernameExists())
    cognito.getCognitoAccount.mockResolvedValue({ status: 'CONFIRMED', sub: 'free-1' })
    documentMock.on(TransactWriteCommand).rejects(conditionFailed())
    await expect(harness.refusal('manageOrganization', INVITE, OWNER)).resolves.toMatchObject({
      code: 'USER_ALREADY_IN_ORGANIZATION',
    })
    expect(cognito.setSignInEnabled).not.toHaveBeenCalled()
    expect(cognito.restartInvitation).not.toHaveBeenCalled()
  })

  it('refuses a free account whose user is deleted', async () => {
    seedOrganization()
    seedUser('gone-1', { organizationId: undefined, status: 'DELETED' })
    cognito.createInvitedAccount.mockRejectedValue(usernameExists())
    cognito.getCognitoAccount.mockResolvedValue({ status: 'CONFIRMED', sub: 'gone-1' })
    await expect(harness.refusal('manageOrganization', INVITE, OWNER)).resolves.toMatchObject({
      code: 'USER_EMAIL_IN_USE',
    })
    expect(cognito.restartInvitation).not.toHaveBeenCalled()
  })
  it('refuses an account that belongs to another organization', async () => {
    seedOrganization()
    seedUser('taken-1', { organizationId: 'org-elsewhere' })
    cognito.createInvitedAccount.mockRejectedValue(usernameExists())
    cognito.getCognitoAccount.mockResolvedValue({ status: 'CONFIRMED', sub: 'taken-1' })
    await expect(harness.refusal('manageOrganization', INVITE, OWNER)).resolves.toMatchObject({
      code: 'USER_EMAIL_IN_USE',
    })
    expect(sentItems()).toHaveLength(0)
  })

  it('reports USER_ALREADY_IN_ORGANIZATION when a concurrent invitation from another organization wins', async () => {
    seedOrganization()
    cognito.createInvitedAccount.mockResolvedValue('new-1')
    documentMock.on(TransactWriteCommand).rejects(conditionFailed())
    await expect(harness.refusal('manageOrganization', INVITE, OWNER)).resolves.toMatchObject({
      code: 'USER_ALREADY_IN_ORGANIZATION',
    })
  })

  it('refuses an invitation once the organization holds MAX_MEMBERSHIPS rows', async () => {
    seedOrganization()
    for (let index = 0; index < 199; index += 1) {
      given(TABLES.membership, `${ORG}#gone-${index}`, {
        organizationId: ORG,
        roleId: VIEWER_ROLE,
        status: 'REMOVED',
        userId: `gone-${index}`,
      })
    }
    await expect(harness.refusal('manageOrganization', INVITE, OWNER)).resolves.toMatchObject({
      code: 'ORGANIZATION_MEMBERSHIP_LIMIT_REACHED',
    })
    expect(cognito.createInvitedAccount).not.toHaveBeenCalled()
  })

  it('refuses a role from another organization', async () => {
    seedOrganization()
    given(TABLES.role, 'role-foreign', { baseLevel: 'STANDARD', organizationId: 'org-elsewhere' })
    await expect(
      harness.refusal('manageOrganization', { ...INVITE, roleId: 'role-foreign' }, OWNER),
    ).resolves.toMatchObject({ code: 'ORGANIZATION_ROLE_NOT_FOUND' })
    expect(cognito.createInvitedAccount).not.toHaveBeenCalled()
  })
})
