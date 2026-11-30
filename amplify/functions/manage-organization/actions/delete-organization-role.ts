/**
 * `manageOrganizationRole(action: DELETE)`: remove a custom role. Owner or admin of the role's organization.
 *
 * The Admin default role cannot go, and neither can a role a member still holds (removed members excepted): move
 * them first.
 */
import type { Actor } from '../../shared/actor'
import { apiError } from '../../shared/api-error'
import { buildAuditTransactItem } from '../build-audit-transact-item'
import { ADMIN_DEFAULT_ROLE_KEY } from '../default-roles'
import { listMembershipsByOrganization } from '../membership-store'
import { buildOrganizationRoleDelete } from '../organization-role-store'
import { requireRoleAdministration } from '../role-access'
import { sendTransaction } from '../transact'

export async function deleteOrganizationRole(actor: Actor, args: { roleId: string }) {
  const role = await requireRoleAdministration(args.roleId, actor.userId)
  if (role.defaultRoleKey === ADMIN_DEFAULT_ROLE_KEY) {
    throw apiError('ORGANIZATION_ROLE_PROTECTED')
  }
  const memberships = await listMembershipsByOrganization(role.organizationId)
  if (memberships === 'OVER_LIMIT') {
    throw apiError('ORGANIZATION_MEMBERSHIP_LIMIT_REACHED')
  }
  if (
    memberships.some(
      (membership) => membership.roleId === role.id && membership.status !== 'REMOVED',
    )
  ) {
    throw apiError('ORGANIZATION_ROLE_IN_USE')
  }
  await sendTransaction(
    [
      buildOrganizationRoleDelete(role.id),
      buildAuditTransactItem(
        {
          authorUserId: actor.userId,
          eventCode: 'ORGANIZATION_ROLE_DELETED',
          previousValue: role.name,
          targetRecordId: role.id,
          targetRecordType: 'OrganizationRole',
        },
        new Date().toISOString(),
      ),
    ],
    'ORGANIZATION_ROLE_NOT_FOUND',
  )
  return { outcome: 'APPLIED', roleId: role.id } as const
}
