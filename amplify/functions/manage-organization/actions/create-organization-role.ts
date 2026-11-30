/**
 * `createOrganizationRole`: a custom role. Owner or admin. The default roles are created with the organization and
 * cannot be made again here.
 */
import { randomUUID } from 'node:crypto'
import { APPROVAL_ABILITIES, ROLE_CAPABILITIES } from '../../../data/enum-values'
import type { Actor } from '../../shared/actor'
import { buildAuditTransactItem } from '../build-audit-transact-item'
import { requireCallerAuthority } from '../organization-access'
import { readOrganizationId } from '../organization-policy'
import { buildOrganizationRoleCreate } from '../organization-role-store'
import { readAllowedList, readBaseLevel, readFeatureAccess, readRoleName } from '../role-policy'
import { sendTransaction } from '../transact'

interface CreateOrganizationRoleArgs {
  approvalAbilities?: readonly unknown[] | null
  baseLevel?: string | null
  capabilities?: readonly unknown[] | null
  featureAccess?: unknown
  name?: string | null
  organizationId?: string | null
}

export async function createOrganizationRole(actor: Actor, args: CreateOrganizationRoleArgs) {
  const callerId = actor.userId
  const organizationId = readOrganizationId(args.organizationId)
  await requireCallerAuthority(organizationId, callerId, 'ADMIN')
  const now = new Date().toISOString()
  const roleId = randomUUID()
  await sendTransaction(
    [
      buildOrganizationRoleCreate({
        approvalAbilities: readAllowedList(
          args.approvalAbilities,
          APPROVAL_ABILITIES,
          'approvalAbilities',
        ),
        baseLevel: readBaseLevel(args.baseLevel),
        capabilities: readAllowedList(args.capabilities, ROLE_CAPABILITIES, 'capabilities'),
        createdAt: now,
        defaultRoleKey: null,
        featureAccess: readFeatureAccess(args.featureAccess),
        id: roleId,
        name: readRoleName(args.name ?? ''),
        organizationId,
        updatedAt: now,
      }),
      buildAuditTransactItem(
        {
          authorUserId: callerId,
          eventCode: 'ORGANIZATION_ROLE_CREATED',
          targetRecordId: roleId,
          targetRecordType: 'OrganizationRole',
        },
        now,
      ),
    ],
    // The only condition is a fresh id being free, so a failure is ours, not the caller's.
    'INTERNAL',
  )
  return { roleId }
}
