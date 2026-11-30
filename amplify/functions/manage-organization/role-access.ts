/**
 * The check the role operations addressed by `roleId` make: the role exists and the caller is its organization's
 * owner or an admin. A stranger gets `ORGANIZATION_ROLE_NOT_FOUND`, the same as for a role that does not exist.
 */
import { apiError } from '../shared/api-error'
import { requireCallerAuthority } from './organization-access'
import { getOrganizationRole, type OrganizationRoleRecord } from './organization-role-store'

export async function requireRoleAdministration(
  roleId: string,
  callerId: string,
): Promise<OrganizationRoleRecord> {
  const role = await getOrganizationRole(roleId)
  if (!role) {
    throw apiError('ORGANIZATION_ROLE_NOT_FOUND')
  }
  await requireCallerAuthority(role.organizationId, callerId, 'ADMIN', {
    notFoundCode: 'ORGANIZATION_ROLE_NOT_FOUND',
  })
  return role
}
