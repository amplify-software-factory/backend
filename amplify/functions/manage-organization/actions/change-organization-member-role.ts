/**
 * `manageOrganizationMember(action: CHANGE_ROLE)`: move one member to another role of the organization. The owner is
 * never re-roled; ownership moves only through `TRANSFER_OWNERSHIP`.
 */
import type { Actor } from '../../shared/actor'
import { apiError, argumentRequired } from '../../shared/api-error'
import { writeMembershipChange } from '../membership-change'
import { readTargetMembership, requireCallerAuthority } from '../organization-access'
import { readOrganizationId } from '../organization-policy'
import { getOrganizationRole } from '../organization-role-store'

interface ChangeRoleArgs {
  organizationId?: string | null
  roleId?: string | null
  userId: string
}

export async function changeOrganizationMemberRole(actor: Actor, args: ChangeRoleArgs) {
  const callerId = actor.userId
  const organizationId = readOrganizationId(args.organizationId)
  const { organization } = await requireCallerAuthority(organizationId, callerId, 'ADMIN')
  const membership = await readTargetMembership(organization, args.userId, callerId)
  if (!args.roleId) {
    throw argumentRequired('roleId')
  }
  const role = await getOrganizationRole(args.roleId)
  if (role?.organizationId !== organizationId) {
    throw apiError('ORGANIZATION_ROLE_NOT_FOUND')
  }
  if (membership.roleId === role.id) {
    return {
      membershipStatus: membership.status,
      organizationId,
      outcome: 'UNCHANGED',
      roleId: role.id,
      userId: args.userId,
    } as const
  }
  await writeMembershipChange({
    attributes: { roleId: role.id },
    audit: {
      authorUserId: callerId,
      eventCode: 'ORGANIZATION_MEMBERSHIP_ROLE_CHANGED',
      newValue: role.id,
      previousValue: membership.roleId,
      targetRecordId: membership.id,
      targetRecordType: 'OrganizationMembership',
    },
    expectedStatus: membership.status,
    organizationId,
    userId: args.userId,
  })
  return {
    membershipStatus: membership.status,
    organizationId,
    outcome: 'APPLIED',
    roleId: role.id,
    userId: args.userId,
  } as const
}
