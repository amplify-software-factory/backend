/**
 * `manageOrganizationMember(action: UNSUSPEND)`: lift a suspension. The change commits first, with its audit entry,
 * and the Cognito account is enabled after it.
 */
import type { Actor } from '../../shared/actor'
import { apiError } from '../../shared/api-error'
import { setSignInEnabled } from '../cognito-store'
import { runAccountCallAfterCommit, writeMembershipChange } from '../membership-change'
import { readTargetMembership, requireCallerAuthority } from '../organization-access'
import { readOrganizationId } from '../organization-policy'
import { getLoginName, getUser } from '../user-store'

interface MemberArgs {
  organizationId?: string | null
  userId: string
}

export async function unsuspendOrganizationMember(actor: Actor, args: MemberArgs) {
  const callerId = actor.userId
  const organizationId = readOrganizationId(args.organizationId)
  const { organization } = await requireCallerAuthority(organizationId, callerId, 'ADMIN')
  const membership = await readTargetMembership(organization, args.userId, callerId)
  if (membership.status === 'ACTIVE') {
    return {
      membershipStatus: 'ACTIVE',
      organizationId,
      outcome: 'UNCHANGED',
      roleId: membership.roleId,
      userId: args.userId,
    } as const
  }
  if (membership.status !== 'SUSPENDED') {
    throw apiError('ORGANIZATION_MEMBERSHIP_NOT_ACTIVE')
  }
  const login = getLoginName(await getUser(args.userId))
  if (!login) {
    throw apiError('ORGANIZATION_MEMBERSHIP_NOT_FOUND')
  }
  await writeMembershipChange({
    attributes: { status: 'ACTIVE' },
    audit: {
      authorUserId: callerId,
      eventCode: 'ORGANIZATION_MEMBERSHIP_UNSUSPENDED',
      newValue: 'ACTIVE',
      previousValue: 'SUSPENDED',
      targetRecordId: membership.id,
      targetRecordType: 'OrganizationMembership',
    },
    expectedStatus: 'SUSPENDED',
    organizationId,
    userId: args.userId,
  })
  await runAccountCallAfterCommit(membership.id, () => setSignInEnabled(login, true))
  return {
    membershipStatus: 'ACTIVE',
    organizationId,
    outcome: 'APPLIED',
    roleId: membership.roleId,
    userId: args.userId,
  } as const
}
