/**
 * The invitee's account is created by `INVITE_MEMBER` itself, so its email carries the temporary prefix: a killed
 * run's leftover is swept like any other temporary human. Cognito sends the invitation to an `example.com` address,
 * which never delivers.
 */
import { randomBytes, randomUUID } from 'node:crypto'
import {
  AdminDeleteUserCommand,
  AdminGetUserCommand,
  AdminSetUserPasswordCommand,
  CognitoIdentityProviderClient,
} from '@aws-sdk/client-cognito-identity-provider'
import { deleteAccountRowsAtCleanup, type Human, signInWithPassword } from '../kit/actors.mts'
import { check, checkError, dataOf } from '../kit/checks.mts'
import { createOrganizationFor, listRoles } from '../kit/organizations.mts'
import { defineSuite, type SuiteContext } from '../kit/suite.mts'
import { smokeConfig } from '../smoke.config.mts'

interface MemberView {
  authority: string
  email: string | null
  membershipStatus: string
  roleName: string | null
  userId: string
}

interface Organization {
  adminRoleId: string | undefined
  id: string
  owner: Human
  viewerRoleId: string | undefined
}

interface Invitation {
  cognito: CognitoIdentityProviderClient
  email: string
  invitee: MemberView
}

const LIST_MEMBERS = `query ($organizationId: ID!) {
  listOrganizationMembers(organizationId: $organizationId) { authority email membershipStatus roleName userId }
}`

const MANAGE_MEMBER = `mutation ($action: OrganizationMemberAction!, $organizationId: ID!, $roleId: ID, $userId: ID!) {
  manageOrganizationMember(action: $action, organizationId: $organizationId, roleId: $roleId, userId: $userId) {
    action membershipStatus organizationId outcome roleId userId
  }
}`

const TRANSFER_OWNERSHIP = `mutation ($newOwnerUserId: ID, $organizationId: ID!) {
  manageOrganization(action: TRANSFER_OWNERSHIP, newOwnerUserId: $newOwnerUserId, organizationId: $organizationId) { outcome }
}`

const READ_CALLER_ACCESS = `query ($organizationId: ID) {
  readOrganization(organizationId: $organizationId) {
    callerAccess { authority featureAccess { level } membershipStatus roleName }
    onboardingProgress { status }
  }
}`

async function openOrganization(context: SuiteContext): Promise<Organization | null> {
  const owner = await context.createHuman('members-owner')
  const id = await createOrganizationFor(context, owner, 'Smoke Members')
  if (!id) {
    return null
  }
  const roles = await listRoles(context, owner, id)
  return {
    adminRoleId: roles.find((role) => role.defaultRoleKey === 'ADMIN')?.id,
    id,
    owner,
    viewerRoleId: roles.find((role) => role.defaultRoleKey === 'VIEWER')?.id,
  }
}

async function listMembers(
  context: SuiteContext,
  organization: Organization,
  caller: Human,
  label: string,
): Promise<MemberView[]> {
  const result = dataOf(
    label,
    await context.gql<{ listOrganizationMembers: MemberView[] }>(caller.jwt, LIST_MEMBERS, {
      organizationId: organization.id,
    }),
  )
  return result?.listOrganizationMembers ?? []
}

function manageMember(
  context: SuiteContext,
  organization: Organization,
  caller: Human,
  action: string,
  roleId: string | undefined,
  userId: string,
) {
  return context.gql<{
    manageOrganizationMember: { membershipStatus: string; outcome: string; roleId: string }
  }>(caller.jwt, MANAGE_MEMBER, {
    action,
    organizationId: organization.id,
    roleId,
    userId,
  })
}

function transferOwnership(
  context: SuiteContext,
  organization: Organization,
  caller: Human,
  newOwnerUserId: string,
) {
  return context.gql<{ manageOrganization: { outcome: string } }>(caller.jwt, TRANSFER_OWNERSHIP, {
    newOwnerUserId,
    organizationId: organization.id,
  })
}

async function inviteMember(
  context: SuiteContext,
  organization: Organization,
): Promise<Invitation | null> {
  const { gql, ledger, target } = context
  const { auth } = target.outputs
  const cognito = new CognitoIdentityProviderClient({ region: auth.aws_region })
  const email = `${smokeConfig.temporaryEmailPrefix}invitee-${randomBytes(4).toString('hex')}@example.com`
  ledger.onCleanup(`invited account ${email}`, () =>
    cognito
      .send(new AdminDeleteUserCommand({ Username: email, UserPoolId: auth.user_pool_id }))
      .catch(() => undefined),
  )
  const invited = dataOf(
    'INVITE_MEMBER',
    await gql<{ manageOrganization: { membershipStatus: string } }>(
      organization.owner.jwt,
      `mutation ($email: String, $organizationId: ID!, $roleId: ID) {
          manageOrganization(action: INVITE_MEMBER, email: $email, fullName: "Smoke Invitee", organizationId: $organizationId, roleId: $roleId) {
            membershipStatus outcome
          }
        }`,
      { email, organizationId: organization.id, roleId: organization.viewerRoleId },
    ),
  )
  check(
    'INVITE_MEMBER creates an INVITED membership',
    invited?.manageOrganization.membershipStatus === 'INVITED',
    invited,
  )

  const invitee = (
    await listMembers(
      context,
      organization,
      organization.owner,
      'listOrganizationMembers as the owner',
    )
  ).find((member) => member.email === email)
  check(
    'the owner sees the invitee, INVITED, with their email',
    invitee?.membershipStatus === 'INVITED' && invitee.authority === 'MEMBER',
    invitee,
  )
  if (!invitee) {
    return null
  }
  deleteAccountRowsAtCleanup(ledger, invitee.userId)
  return { cognito, email, invitee }
}

async function resendInvitation(
  context: SuiteContext,
  organization: Organization,
  invitee: MemberView,
): Promise<void> {
  check(
    'RESEND_INVITATION to a member who has not signed in yet',
    dataOf(
      'RESEND_INVITATION',
      await manageMember(
        context,
        organization,
        organization.owner,
        'RESEND_INVITATION',
        undefined,
        invitee.userId,
      ),
    )?.manageOrganizationMember.outcome === 'APPLIED',
  )
}

async function signInAsInvitee(context: SuiteContext, invitation: Invitation): Promise<Human> {
  const { auth } = context.target.outputs
  const secret = `Pw-${randomBytes(12).toString('hex')}!aA1`
  await invitation.cognito.send(
    new AdminSetUserPasswordCommand({
      Password: secret,
      Permanent: true,
      Username: invitation.email,
      UserPoolId: auth.user_pool_id,
    }),
  )
  const tokens = await signInWithPassword(context.target, invitation.email, secret)
  return {
    email: invitation.email,
    idToken: tokens.idToken,
    jwt: tokens.accessToken,
    userId: invitation.invitee.userId,
  }
}

async function acceptInvitation(
  context: SuiteContext,
  organization: Organization,
  member: Human,
): Promise<void> {
  const ensured = dataOf(
    'ensureUserRecord as the invitee',
    await context.gql<{
      ensureUserRecord: { organizationId: string | null; userCreated: boolean }
    }>(member.jwt, 'mutation { ensureUserRecord { organizationId userCreated } }'),
  )
  check(
    "the invitee's first sign-in returns the organization, and the row already existed",
    ensured?.ensureUserRecord.organizationId === organization.id &&
      ensured.ensureUserRecord.userCreated === false,
    ensured,
  )
  const accepted = (
    await listMembers(
      context,
      organization,
      organization.owner,
      'listOrganizationMembers after acceptance',
    )
  ).find((row) => row.userId === member.userId)
  check(
    'the invitation is ACTIVE after the first sign-in',
    accepted?.membershipStatus === 'ACTIVE',
    accepted,
  )
  checkError(
    'createOrganization by an invitee who now belongs to an organization',
    await context.gql(
      member.jwt,
      'mutation { createOrganization(name: "Second") { organizationId } }',
    ),
    'USER_ALREADY_IN_ORGANIZATION',
    'CONFLICT',
  )
}

async function checkMemberView(
  context: SuiteContext,
  organization: Organization,
  member: Human,
): Promise<void> {
  const seenByMember = await listMembers(
    context,
    organization,
    member,
    'listOrganizationMembers as a member',
  )
  check(
    'a member sees active members only, and no emails',
    seenByMember.length === 2 &&
      seenByMember.every((row) => row.email === null && row.membershipStatus === 'ACTIVE'),
    seenByMember,
  )
  const memberAccess = dataOf(
    'readOrganization as a member',
    await context.gql<{
      readOrganization: {
        callerAccess: { authority: string; roleName: string }
        onboardingProgress: { status: string } | null
      }
    }>(member.jwt, READ_CALLER_ACCESS, {}),
  )
  check(
    'a Viewer reads their own grants, and none of the fields only owners and admins see',
    memberAccess?.readOrganization.callerAccess.authority === 'MEMBER' &&
      memberAccess.readOrganization.callerAccess.roleName === 'Viewer' &&
      memberAccess.readOrganization.onboardingProgress === null,
    memberAccess,
  )
  checkError(
    'a Viewer editing the organization',
    await context.gql(
      member.jwt,
      'mutation ($organizationId: ID!) { updateOrganization(name: "Mine", organizationId: $organizationId) { outcome } }',
      {
        organizationId: organization.id,
      },
    ),
    'ORGANIZATION_ADMIN_REQUIRED',
    'PERMISSION_DENIED',
  )
}

async function changeMemberRoles(
  context: SuiteContext,
  organization: Organization,
  member: Human,
): Promise<void> {
  const promoted = dataOf(
    'CHANGE_ROLE to Admin',
    await manageMember(
      context,
      organization,
      organization.owner,
      'CHANGE_ROLE',
      organization.adminRoleId,
      member.userId,
    ),
  )
  check(
    'CHANGE_ROLE moves the member to Admin',
    promoted?.manageOrganizationMember.roleId === organization.adminRoleId,
    promoted,
  )
  checkError(
    'an admin suspending the owner',
    await manageMember(
      context,
      organization,
      member,
      'SUSPEND',
      undefined,
      organization.owner.userId,
    ),
    'ORGANIZATION_OWNER_PROTECTED',
    'PERMISSION_DENIED',
  )
  checkError(
    'an admin suspending themselves',
    await manageMember(context, organization, member, 'SUSPEND', undefined, member.userId),
    'ORGANIZATION_SELF_PROTECTED',
    'PERMISSION_DENIED',
  )
  checkError(
    'an admin changing their own role',
    await manageMember(
      context,
      organization,
      member,
      'CHANGE_ROLE',
      organization.adminRoleId,
      member.userId,
    ),
    'ORGANIZATION_SELF_PROTECTED',
    'PERMISSION_DENIED',
  )
}

async function handOverOwnership(
  context: SuiteContext,
  organization: Organization,
  member: Human,
): Promise<void> {
  const { owner } = organization
  checkError(
    'an admin transferring ownership',
    await transferOwnership(context, organization, member, member.userId),
    'ORGANIZATION_OWNER_REQUIRED',
    'PERMISSION_DENIED',
  )
  checkError(
    'the owner transferring ownership to themselves',
    await transferOwnership(context, organization, owner, owner.userId),
    'ARGUMENT_INVALID',
    'INVALID_ARGUMENT',
  )
  checkError(
    'the owner transferring ownership to someone outside the organization',
    await transferOwnership(context, organization, owner, randomUUID()),
    'ORGANIZATION_MEMBERSHIP_NOT_ACTIVE',
    'CONFLICT',
  )
  check(
    'TRANSFER_OWNERSHIP to the member',
    dataOf('transfer', await transferOwnership(context, organization, owner, member.userId))
      ?.manageOrganization.outcome === 'APPLIED',
  )
  const afterTransfer = await listMembers(
    context,
    organization,
    owner,
    'listOrganizationMembers after transfer',
  )
  check(
    'the new owner is OWNER, and the former owner an ADMIN',
    afterTransfer.find((row) => row.userId === member.userId)?.authority === 'OWNER' &&
      afterTransfer.find((row) => row.userId === owner.userId)?.authority === 'ADMIN',
    afterTransfer,
  )
  checkError(
    'the former owner transferring ownership again',
    await transferOwnership(context, organization, owner, member.userId),
    'ORGANIZATION_OWNER_REQUIRED',
    'PERMISSION_DENIED',
  )
}

async function takeBackOwnership(
  context: SuiteContext,
  organization: Organization,
  member: Human,
): Promise<void> {
  checkError(
    'the former owner deactivating the organization',
    await context.gql(
      organization.owner.jwt,
      'mutation ($organizationId: ID!) { manageOrganization(action: DEACTIVATE, organizationId: $organizationId) { outcome } }',
      { organizationId: organization.id },
    ),
    'ORGANIZATION_OWNER_REQUIRED',
    'PERMISSION_DENIED',
  )
  check(
    'TRANSFER_OWNERSHIP back',
    dataOf(
      'transfer back',
      await transferOwnership(context, organization, member, organization.owner.userId),
    )?.manageOrganization.outcome === 'APPLIED',
  )
}

async function suspendMember(
  context: SuiteContext,
  organization: Organization,
  member: Human,
): Promise<void> {
  check(
    'SUSPEND',
    dataOf(
      'SUSPEND',
      await manageMember(
        context,
        organization,
        organization.owner,
        'SUSPEND',
        undefined,
        member.userId,
      ),
    )?.manageOrganizationMember.membershipStatus === 'SUSPENDED',
  )
  checkError(
    'the owner transferring ownership to a suspended member',
    await transferOwnership(context, organization, organization.owner, member.userId),
    'ORGANIZATION_MEMBERSHIP_NOT_ACTIVE',
    'CONFLICT',
  )
  const suspendedAccess = dataOf(
    'readOrganization as a suspended member',
    await context.gql<{
      readOrganization: {
        callerAccess: {
          authority: string | null
          featureAccess: unknown[]
          membershipStatus: string
        }
      }
    }>(member.jwt, READ_CALLER_ACCESS, { organizationId: organization.id }),
  )
  check(
    'a suspended member sees where they stand, with no grants',
    suspendedAccess?.readOrganization.callerAccess.membershipStatus === 'SUSPENDED' &&
      suspendedAccess.readOrganization.callerAccess.authority === null &&
      suspendedAccess.readOrganization.callerAccess.featureAccess.length === 0,
    suspendedAccess,
  )
  check(
    'UNSUSPEND',
    dataOf(
      'UNSUSPEND',
      await manageMember(
        context,
        organization,
        organization.owner,
        'UNSUSPEND',
        undefined,
        member.userId,
      ),
    )?.manageOrganizationMember.membershipStatus === 'ACTIVE',
  )
}

async function removeMember(
  context: SuiteContext,
  organization: Organization,
  invitation: Invitation,
  member: Human,
): Promise<void> {
  check(
    'REMOVE',
    dataOf(
      'REMOVE',
      await manageMember(
        context,
        organization,
        organization.owner,
        'REMOVE',
        undefined,
        member.userId,
      ),
    )?.manageOrganizationMember.membershipStatus === 'REMOVED',
  )
  const released = dataOf(
    'getUser as the removed member',
    await context.gql<{ getUser: { organizationId: string | null } | null }>(
      member.jwt,
      'query ($id: ID!) { getUser(id: $id) { organizationId } }',
      {
        id: member.userId,
      },
    ),
  )
  check(
    "removal releases the member's organization",
    released?.getUser?.organizationId === null,
    released,
  )
  const formerMembers = await listMembers(
    context,
    organization,
    organization.owner,
    'listOrganizationMembers after removal',
  )
  check(
    'the owner still sees the removed member, as REMOVED',
    formerMembers.find((row) => row.userId === member.userId)?.membershipStatus === 'REMOVED',
    formerMembers,
  )
  const removedAccount = await invitation.cognito.send(
    new AdminGetUserCommand({
      Username: invitation.email,
      UserPoolId: context.target.outputs.auth.user_pool_id,
    }),
  )
  check('removal leaves the account able to sign in', removedAccount.Enabled === true, {
    enabled: removedAccount.Enabled,
  })
}

async function joinAnotherOrganization(context: SuiteContext, email: string): Promise<void> {
  const otherOwner = await context.createHuman('members-other-owner')
  const otherOrganizationId = await createOrganizationFor(context, otherOwner, 'Smoke Other')
  if (!otherOrganizationId) {
    return
  }
  const otherViewerRoleId = (await listRoles(context, otherOwner, otherOrganizationId)).find(
    (role) => role.defaultRoleKey === 'VIEWER',
  )?.id
  const joined = dataOf(
    'INVITE_MEMBER from another organization',
    await context.gql<{ manageOrganization: { membershipStatus: string } }>(
      otherOwner.jwt,
      `mutation ($email: String, $organizationId: ID!, $roleId: ID) {
          manageOrganization(action: INVITE_MEMBER, email: $email, fullName: "Smoke Invitee", organizationId: $organizationId, roleId: $roleId) {
            membershipStatus outcome
          }
        }`,
      { email, organizationId: otherOrganizationId, roleId: otherViewerRoleId },
    ),
  )
  check(
    'another organization can invite the removed member',
    joined?.manageOrganization.membershipStatus === 'INVITED',
    joined,
  )
}

const INVITE_MEMBER = `mutation ($email: String, $organizationId: ID!, $roleId: ID) {
  manageOrganization(action: INVITE_MEMBER, email: $email, fullName: "Smoke Invitee", organizationId: $organizationId, roleId: $roleId) {
    membershipStatus outcome
  }
}`
const READ_ORGANIZATION = `query ($organizationId: ID) {
  readOrganization(organizationId: $organizationId) { organizationId }
}`

function inviteAgain(
  context: SuiteContext,
  inviter: Human,
  organizationId: string,
  roleId: string | undefined,
  email: string,
) {
  return context.gql<{ manageOrganization: { membershipStatus: string } }>(
    inviter.jwt,
    INVITE_MEMBER,
    { email, organizationId, roleId },
  )
}

/** A person who already belongs to an organization cannot be invited by it again, or by another one. */
async function checkInviteRefusals(
  context: SuiteContext,
  organization: Organization,
  member: Human,
): Promise<void> {
  checkError(
    'INVITE_MEMBER of a member of this organization',
    await inviteAgain(
      context,
      organization.owner,
      organization.id,
      organization.viewerRoleId,
      member.email,
    ),
    'ORGANIZATION_MEMBERSHIP_ALREADY_EXISTS',
    'CONFLICT',
  )
  const otherOwner = await context.createHuman('members-invite-owner')
  const otherId = await createOrganizationFor(context, otherOwner, 'Smoke Invite Other')
  if (!otherId) {
    return
  }
  const otherViewerRoleId = (await listRoles(context, otherOwner, otherId)).find(
    (role) => role.defaultRoleKey === 'VIEWER',
  )?.id
  // The invite refuses an account that belongs to another organization with USER_EMAIL_IN_USE; USER_ALREADY_IN_ORGANIZATION
  // is for a person who left this organization and joined another (invite-organization-member.ts, resolveAccount).
  checkError(
    'INVITE_MEMBER of a member of another organization',
    await inviteAgain(context, otherOwner, otherId, otherViewerRoleId, member.email),
    'USER_EMAIL_IN_USE',
    'CONFLICT',
  )
}

/** An admin cannot remove the owner: ownership moves only through TRANSFER_OWNERSHIP. */
async function checkAdminRemovingOwner(
  context: SuiteContext,
  organization: Organization,
  admin: Human,
): Promise<void> {
  checkError(
    'an admin removing the owner',
    await manageMember(
      context,
      organization,
      admin,
      'REMOVE',
      undefined,
      organization.owner.userId,
    ),
    'ORGANIZATION_OWNER_PROTECTED',
    'PERMISSION_DENIED',
  )
}

/** A removed member keeps the account, but no longer reads the organization and has none on sign-in. */
async function checkRemovedAccess(
  context: SuiteContext,
  organization: Organization,
  member: Human,
): Promise<void> {
  checkError(
    'a removed member reading the organization',
    await context.gql(member.jwt, READ_ORGANIZATION, { organizationId: organization.id }),
    'ORGANIZATION_NOT_FOUND',
    'NOT_FOUND',
  )
  const ensured = dataOf(
    'ensureUserRecord as the removed member',
    await context.gql<{ ensureUserRecord: { organizationId: string | null } }>(
      member.jwt,
      'mutation { ensureUserRecord { organizationId } }',
    ),
  )
  check(
    'ensureUserRecord after removal returns no organization',
    ensured?.ensureUserRecord.organizationId === null,
    ensured,
  )
}

/** An invitee who never signed in can be removed, and the same organization can invite that email again. */
async function checkInvitedRemoval(
  context: SuiteContext,
  organization: Organization,
): Promise<void> {
  const invitation = await inviteMember(context, organization)
  if (!invitation) {
    return
  }
  const removed = await manageMember(
    context,
    organization,
    organization.owner,
    'REMOVE',
    undefined,
    invitation.invitee.userId,
  )
  check(
    'REMOVE of an INVITED member gives REMOVED',
    dataOf('REMOVE of an invitee', removed)?.manageOrganizationMember.membershipStatus ===
      'REMOVED',
    removed,
  )
  const account = await invitation.cognito.send(
    new AdminGetUserCommand({
      Username: invitation.email,
      UserPoolId: context.target.outputs.auth.user_pool_id,
    }),
  )
  check('removing an invitee leaves their account able to sign in', account.Enabled === true, {
    enabled: account.Enabled,
  })
  const reinvited = dataOf(
    'INVITE_MEMBER of the removed invitee',
    await inviteAgain(
      context,
      organization.owner,
      organization.id,
      organization.viewerRoleId,
      invitation.email,
    ),
  )
  check(
    'the same organization re-invites the removed email, as INVITED',
    reinvited?.manageOrganization.membershipStatus === 'INVITED',
    reinvited,
  )
}

export const suite = defineSuite({
  name: 'members',
  run: async (context) => {
    const organization = await openOrganization(context)
    if (!organization) {
      return
    }
    const invitation = await inviteMember(context, organization)
    if (!invitation) {
      return
    }
    await resendInvitation(context, organization, invitation.invitee)
    const member = await signInAsInvitee(context, invitation)
    await acceptInvitation(context, organization, member)
    await checkMemberView(context, organization, member)
    await checkInviteRefusals(context, organization, member)
    await changeMemberRoles(context, organization, member)
    await checkAdminRemovingOwner(context, organization, member)
    await handOverOwnership(context, organization, member)
    await takeBackOwnership(context, organization, member)
    await suspendMember(context, organization, member)
    await removeMember(context, organization, invitation, member)
    await checkRemovedAccess(context, organization, member)
    await checkInvitedRemoval(context, organization)
    await joinAnotherOrganization(context, invitation.email)
  },
})
