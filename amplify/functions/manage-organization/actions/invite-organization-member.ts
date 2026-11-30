/**
 * `manageOrganization(action: INVITE_MEMBER)`: an owner or admin invites a person by name, email and role.
 *
 * Four cases, decided before any change is made:
 *
 * - **New person.** Cognito creates the account and sends the invitation. One transaction then writes the `User` row,
 *   already pointing at this organization, and the `INVITED` membership.
 * - **Interrupted invitation (resume).** An earlier attempt created the account but failed before the transaction.
 *   The account still waits for its first password and has no `User` row, so the invitation picks up where it stopped.
 * - **Free account (join).** A person with an account but no organization: they left or were removed from another
 *   organization, or theirs was deleted. They claim `User.organizationId`, get a new `INVITED` membership, and the
 *   invitation email with a fresh temporary password.
 * - **Removed member (reinstate).** A person removed from this organization is invited again. Their account is enabled
 *   and sent a new invitation email, they claim `User.organizationId` again, and the membership moves from `REMOVED` back to
 *   `INVITED`.
 *
 * Every other existing account is refused, so an invitation never takes over an account that belongs elsewhere. The
 * `User.organizationId` claim makes that hold under concurrent invitations from two organizations.
 */
import type { Actor } from '../../shared/actor'
import { apiError, argumentRequired } from '../../shared/api-error'
import { buildUserRecord } from '../../shared/build-user-record'
import type { InvitationEmailContext } from '../../shared/invitation-email-metadata'
import type { RouteRequest } from '../../shared/serve-route'
import { buildAuditTransactItem } from '../build-audit-transact-item'
import {
  createInvitedAccount,
  getCognitoAccount,
  restartInvitation,
  setSignInEnabled,
} from '../cognito-store'
import {
  buildMembershipCreate,
  buildMembershipId,
  buildMembershipUpdate,
  getMembership,
  listMembershipsByOrganization,
  MAX_MEMBERSHIPS,
} from '../membership-store'
import { requireCallerAuthority } from '../organization-access'
import { readEmail, readMemberName, readOrganizationId } from '../organization-policy'
import { getOrganizationRole } from '../organization-role-store'
import { readInvitationContext } from '../read-invitation-context'
import { sendTransaction, type TransactItem } from '../transact'
import {
  buildUserCreate,
  buildUserOrganizationClaim,
  getUser,
  type UserRecord,
} from '../user-store'

interface InviteArgs {
  email?: string | null
  fullName?: string | null
  organizationId?: string | null
  roleId?: string | null
}

/** How the invitee's account was found, which decides what changes once the checks pass. */
type Resolution = {
  mode: 'JOIN' | 'NEW' | 'REINSTATE' | 'RESUME'
  user: UserRecord | undefined
  userId: string
}

function isUsernameExists(error: unknown): boolean {
  return error instanceof Error && error.name === 'UsernameExistsException'
}

// Creating the account is safe to repeat. Every other write waits until the caller's checks have passed.
async function resolveAccount(
  email: string,
  fullName: string,
  organizationId: string,
  invitationEmail: InvitationEmailContext,
): Promise<Resolution> {
  try {
    const userId = await createInvitedAccount(email, fullName, invitationEmail)
    return { mode: 'NEW', user: undefined, userId }
  } catch (error) {
    if (!isUsernameExists(error)) {
      throw error
    }
  }
  const account = await getCognitoAccount(email)
  if (!account?.sub) {
    throw apiError('USER_EMAIL_IN_USE')
  }
  const user = await getUser(account.sub)
  if (!user && account.status === 'FORCE_CHANGE_PASSWORD') {
    return { mode: 'RESUME', user, userId: account.sub }
  }
  const earlier = await getMembership(organizationId, account.sub)
  if (user && earlier?.status === 'REMOVED') {
    return { mode: 'REINSTATE', user, userId: account.sub }
  }
  if (user?.organizationId === organizationId) {
    throw apiError('ORGANIZATION_MEMBERSHIP_ALREADY_EXISTS')
  }
  if (user && !user.organizationId && user.status === 'ACTIVE') {
    return { mode: 'JOIN', user, userId: account.sub }
  }
  throw apiError('USER_EMAIL_IN_USE')
}

async function requireInvitableSeat(organizationId: string): Promise<void> {
  const memberships = await listMembershipsByOrganization(organizationId)
  if (memberships === 'OVER_LIMIT' || memberships.length >= MAX_MEMBERSHIPS) {
    throw apiError('ORGANIZATION_MEMBERSHIP_LIMIT_REACHED', {
      details: { maxMemberships: MAX_MEMBERSHIPS },
    })
  }
}

/** The fields that decide the transaction: who invites, whom, and in which case the account was found. */
interface InvitationItemsInput {
  callerId: string
  email: string
  fullName: string
  mode: Resolution['mode']
  organizationId: string
  roleId: string
  userId: string
}

function buildInvitationItems({
  callerId,
  email,
  fullName,
  mode,
  organizationId,
  roleId,
  userId,
}: InvitationItemsInput): TransactItem[] {
  const now = new Date().toISOString()
  const invitation = {
    invitedAt: now,
    invitedByUserId: callerId,
    removedAt: null,
    roleId,
    status: 'INVITED' as const,
    updatedAt: now,
  }
  const membershipCreate = buildMembershipCreate({
    createdAt: now,
    id: buildMembershipId(organizationId, userId),
    organizationId,
    userId,
    ...invitation,
  })
  const items: TransactItem[] =
    mode === 'REINSTATE'
      ? [
          buildUserOrganizationClaim(userId, organizationId),
          buildMembershipUpdate(organizationId, userId, invitation, 'REMOVED'),
        ]
      : mode === 'JOIN'
        ? [buildUserOrganizationClaim(userId, organizationId), membershipCreate]
        : [
            buildUserCreate(
              buildUserRecord({
                cognitoUsername: undefined,
                createdAt: now,
                email,
                fullName,
                organizationId,
                userId,
              }),
            ),
            membershipCreate,
          ]
  items.push(
    buildAuditTransactItem(
      {
        authorUserId: callerId,
        eventCode: 'ORGANIZATION_MEMBERSHIP_INVITED',
        newValue: 'INVITED',
        targetRecordId: buildMembershipId(organizationId, userId),
        targetRecordType: 'OrganizationMembership',
      },
      now,
    ),
  )
  return items
}

// Must belong to this organization, or an admin could grant another organization's role.
async function readInvitableRole(organizationId: string, roleId: string | null | undefined) {
  if (!roleId) {
    throw argumentRequired('roleId')
  }
  const role = await getOrganizationRole(roleId)
  if (role?.organizationId !== organizationId) {
    throw apiError('ORGANIZATION_ROLE_NOT_FOUND')
  }
  return role
}

export async function inviteOrganizationMember(
  actor: Actor,
  args: InviteArgs,
  request: RouteRequest,
) {
  const callerId = actor.userId
  const organizationId = readOrganizationId(args.organizationId)
  const { organization } = await requireCallerAuthority(organizationId, callerId, 'ADMIN')
  const fullName = readMemberName(args.fullName)
  const email = readEmail(args.email)
  const role = await readInvitableRole(organizationId, args.roleId)
  await requireInvitableSeat(organizationId)

  const invitationEmail = await readInvitationContext(organization, callerId, request)
  const { mode, user, userId } = await resolveAccount(
    email,
    fullName,
    organizationId,
    invitationEmail,
  )
  if (user?.organizationId) {
    throw apiError(
      user.organizationId === organizationId
        ? 'ORGANIZATION_MEMBERSHIP_ALREADY_EXISTS'
        : 'USER_ALREADY_IN_ORGANIZATION',
    )
  }

  const items = buildInvitationItems({
    callerId,
    email,
    fullName,
    mode,
    organizationId,
    roleId: role.id,
    userId,
  })
  await sendTransaction(items, 'USER_ALREADY_IN_ORGANIZATION')
  // After the claim, so a refused invitation never resets the password of an account another organization won.
  // A failure here leaves an INVITED member that RESEND_INVITATION recovers.
  if (mode === 'REINSTATE' || mode === 'JOIN') {
    await setSignInEnabled(email, true)
    await restartInvitation(email, invitationEmail)
  }
  return { membershipStatus: 'INVITED', organizationId, outcome: 'APPLIED' } as const
}
