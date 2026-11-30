/**
 * `listOrganizationMembers(organizationId)`: the people in an organization.
 *
 * Any active member may read the list, and sees active members only. The owner and admins also see invited, suspended
 * and removed members, and every email.
 */
import type { Actor } from '../../shared/actor'
import { apiError } from '../../shared/api-error'
import { describeMemberAuthority, hasAuthority } from '../authority-policy'
import { listMembershipsByOrganization } from '../membership-store'
import { requireCallerAuthority } from '../organization-access'
import { readOrganizationId } from '../organization-policy'
import { listRolesByOrganization } from '../organization-role-store'
import { getUsers } from '../user-store'

export async function listOrganizationMembers(
  actor: Actor,
  args: { organizationId?: string | null },
) {
  const organizationId = readOrganizationId(args.organizationId)
  const { authority, organization } = await requireCallerAuthority(
    organizationId,
    actor.userId,
    'MEMBER',
    {
      allowInactiveOrganization: true,
    },
  )
  const seesEveryone = hasAuthority(authority, 'ADMIN')
  const memberships = await listMembershipsByOrganization(organizationId)
  if (memberships === 'OVER_LIMIT') {
    throw apiError('ORGANIZATION_MEMBERSHIP_LIMIT_REACHED')
  }
  const visible = memberships.filter((membership) => seesEveryone || membership.status === 'ACTIVE')
  const [users, roles] = await Promise.all([
    getUsers(visible.map((membership) => membership.userId)),
    listRolesByOrganization(organizationId),
  ])
  const rolesById = new Map(roles.map((role) => [role.id, role]))
  return visible.map((membership) => {
    const user = users.get(membership.userId)
    const role = rolesById.get(membership.roleId)
    return {
      authority: describeMemberAuthority(
        membership.userId,
        organization.ownerUserId,
        role?.baseLevel,
      ),
      email: seesEveryone ? (user?.email ?? null) : null,
      fullName: user?.fullName ?? null,
      jobTitle: user?.jobTitle ?? null,
      membershipStatus: membership.status,
      profileImage: user?.profileImage ?? null,
      roleId: membership.roleId,
      roleName: role?.name ?? null,
      userId: membership.userId,
    }
  })
}
