/**
 * `manageOrganizationMember(action: SUSPEND)`: block an active member's sign-in. Their data and assignments stay.
 *
 * The change commits first, with its audit entry. If the Cognito call then fails, it is logged and the member stays
 * suspended in the data, which still refuses them.
 */
import type { Actor } from '../../shared/actor'
import { apiError } from '../../shared/api-error'
import { setSignInEnabled, signOutEverywhere } from '../cognito-store'
import { runAccountCallAfterCommit, writeMembershipChange } from '../membership-change'
import { readTargetMembership, requireCallerAuthority } from '../organization-access'
import { readOrganizationId } from '../organization-policy'
import { getLoginName, getUser } from '../user-store'

interface MemberArgs {
  organizationId?: string | null
  userId: string
}

export async function suspendOrganizationMember(actor: Actor, args: MemberArgs) {
  const callerId = actor.userId
  const organizationId = readOrganizationId(args.organizationId)
  const { organization } = await requireCallerAuthority(organizationId, callerId, 'ADMIN')
  const membership = await readTargetMembership(organization, args.userId, callerId)
  if (membership.status === 'SUSPENDED') {
    return {
      membershipStatus: 'SUSPENDED',
      organizationId,
      outcome: 'UNCHANGED',
      roleId: membership.roleId,
      userId: args.userId,
    } as const
  }
  if (membership.status !== 'ACTIVE') {
    throw apiError('ORGANIZATION_MEMBERSHIP_NOT_ACTIVE')
  }
  const login = getLoginName(await getUser(args.userId))
  if (!login) {
    throw apiError('ORGANIZATION_MEMBERSHIP_NOT_FOUND')
  }
  await writeMembershipChange({
    attributes: { status: 'SUSPENDED' },
    audit: {
      authorUserId: callerId,
      eventCode: 'ORGANIZATION_MEMBERSHIP_SUSPENDED',
      newValue: 'SUSPENDED',
      previousValue: 'ACTIVE',
      targetRecordId: membership.id,
      targetRecordType: 'OrganizationMembership',
    },
    expectedStatus: 'ACTIVE',
    organizationId,
    userId: args.userId,
  })
  await runAccountCallAfterCommit(membership.id, async () => {
    await setSignInEnabled(login, false)
    await signOutEverywhere(login)
  })
  return {
    membershipStatus: 'SUSPENDED',
    organizationId,
    outcome: 'APPLIED',
    roleId: membership.roleId,
    userId: args.userId,
  } as const
}
