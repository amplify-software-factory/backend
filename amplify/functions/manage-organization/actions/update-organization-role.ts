/**
 * `updateOrganizationRole`: change a role's name, base level, grid, capabilities or approval abilities. Owner or
 * admin of the role's organization. An omitted or null argument is unchanged.
 *
 * The Admin default role keeps its `ADMIN` base level, so the organization always has a role with authority.
 */
import { APPROVAL_ABILITIES, ROLE_CAPABILITIES } from '../../../data/enum-values'
import type { Actor } from '../../shared/actor'
import { apiError, argumentRequired } from '../../shared/api-error'
import { isSameValue } from '../../shared/is-same-value'
import { buildAuditTransactItem } from '../build-audit-transact-item'
import { ADMIN_DEFAULT_ROLE_KEY } from '../default-roles'
import {
  buildOrganizationRoleUpdate,
  type OrganizationRoleRecord,
} from '../organization-role-store'
import { requireRoleAdministration } from '../role-access'
import { readAllowedList, readBaseLevel, readFeatureAccess, readRoleName } from '../role-policy'
import { sendTransaction } from '../transact'

interface UpdateOrganizationRoleArgs {
  approvalAbilities?: readonly unknown[] | null
  baseLevel?: string | null
  capabilities?: readonly unknown[] | null
  featureAccess?: unknown
  name?: string | null
  roleId?: string | null
}

function isGiven<T>(value: T | null | undefined): value is T {
  return value !== undefined && value !== null
}

function readRoleChanges(args: UpdateOrganizationRoleArgs): Partial<OrganizationRoleRecord> {
  return {
    ...(isGiven(args.approvalAbilities)
      ? {
          approvalAbilities: readAllowedList(
            args.approvalAbilities,
            APPROVAL_ABILITIES,
            'approvalAbilities',
          ),
        }
      : {}),
    ...(isGiven(args.baseLevel) ? { baseLevel: readBaseLevel(args.baseLevel) } : {}),
    ...(isGiven(args.capabilities)
      ? { capabilities: readAllowedList(args.capabilities, ROLE_CAPABILITIES, 'capabilities') }
      : {}),
    ...(isGiven(args.featureAccess)
      ? { featureAccess: readFeatureAccess(args.featureAccess) }
      : {}),
    ...(isGiven(args.name) ? { name: readRoleName(args.name) } : {}),
  }
}

export async function updateOrganizationRole(actor: Actor, args: UpdateOrganizationRoleArgs) {
  if (!args.roleId) {
    throw argumentRequired('roleId')
  }
  const role = await requireRoleAdministration(args.roleId, actor.userId)
  const changes = readRoleChanges(args)
  if (
    role.defaultRoleKey === ADMIN_DEFAULT_ROLE_KEY &&
    changes.baseLevel &&
    changes.baseLevel !== 'ADMIN'
  ) {
    throw apiError('ORGANIZATION_ROLE_PROTECTED')
  }
  const changed = Object.entries(changes).filter(
    ([field, value]) => !isSameValue(role[field as keyof OrganizationRoleRecord], value),
  )
  if (changed.length === 0) {
    return { outcome: 'UNCHANGED', roleId: role.id } as const
  }
  const now = new Date().toISOString()
  await sendTransaction(
    [
      buildOrganizationRoleUpdate(role.id, Object.fromEntries(changed)),
      buildAuditTransactItem(
        {
          authorUserId: actor.userId,
          eventCode: 'ORGANIZATION_ROLE_UPDATED',
          newValue: JSON.stringify(Object.fromEntries(changed)),
          targetRecordId: role.id,
          targetRecordType: 'OrganizationRole',
        },
        now,
      ),
    ],
    'ORGANIZATION_ROLE_NOT_FOUND',
  )
  return { outcome: 'APPLIED', roleId: role.id } as const
}
