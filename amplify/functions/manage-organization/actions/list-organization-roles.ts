/**
 * `listOrganizationRoles(organizationId)`: the roles of an organization, with how many active members hold each.
 * Owner or admin.
 */
import type { Actor } from '../../shared/actor'
import { apiError } from '../../shared/api-error'
import { listMembershipsByOrganization } from '../membership-store'
import { requireCallerAuthority } from '../organization-access'
import { readOrganizationId } from '../organization-policy'
import { listRolesByOrganization } from '../organization-role-store'

export async function listOrganizationRoles(
  actor: Actor,
  args: { organizationId?: string | null },
) {
  const organizationId = readOrganizationId(args.organizationId)
  await requireCallerAuthority(organizationId, actor.userId, 'ADMIN', {
    allowInactiveOrganization: true,
  })
  const memberships = await listMembershipsByOrganization(organizationId)
  if (memberships === 'OVER_LIMIT') {
    throw apiError('ORGANIZATION_MEMBERSHIP_LIMIT_REACHED')
  }
  const roles = await listRolesByOrganization(organizationId)
  return roles.map((role) => ({
    approvalAbilities: role.approvalAbilities,
    baseLevel: role.baseLevel,
    capabilities: role.capabilities,
    createdAt: role.createdAt,
    defaultRoleKey: role.defaultRoleKey ?? null,
    featureAccess: role.featureAccess,
    id: role.id,
    memberCount: memberships.filter(
      (membership) => membership.roleId === role.id && membership.status === 'ACTIVE',
    ).length,
    name: role.name,
    organizationId,
    updatedAt: role.updatedAt,
  }))
}
