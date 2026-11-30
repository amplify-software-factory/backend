/**
 * `manageOrganization(action: TRANSFER_OWNERSHIP)`: the owner hands the organization to an active member.
 *
 * Ownership is `Organization.ownerUserId` alone, so the handover moves that one field. The new owner keeps their role,
 * which owner authority overrides. The former owner ends on the Admin default role ("the former owner becomes an
 * Admin"); a first owner already holds it. One transaction checks that the new owner is still active and that the
 * owner has not changed meanwhile.
 */
import type { Actor } from '../../shared/actor'
import { apiError, argumentError } from '../../shared/api-error'
import { buildAuditTransactItem } from '../build-audit-transact-item'
import { ADMIN_DEFAULT_ROLE_KEY } from '../default-roles'
import {
  buildMembershipStatusCheck,
  buildMembershipUpdate,
  getMembership,
} from '../membership-store'
import { requireCallerAuthority } from '../organization-access'
import { readOrganizationId } from '../organization-policy'
import { listRolesByOrganization } from '../organization-role-store'
import { buildOwnershipTransfer } from '../organization-store'
import { sendTransaction, type TransactItem } from '../transact'

interface TransferArgs {
  newOwnerUserId?: string | null
  organizationId?: string | null
}

export async function transferOrganizationOwnership(actor: Actor, args: TransferArgs) {
  const callerId = actor.userId
  const organizationId = readOrganizationId(args.organizationId)
  const { membership } = await requireCallerAuthority(organizationId, callerId, 'OWNER')
  const newOwnerUserId = args.newOwnerUserId?.trim() ?? ''
  if (!newOwnerUserId || newOwnerUserId === callerId) {
    throw argumentError('ARGUMENT_INVALID', 'newOwnerUserId', { problem: 'choose another member' })
  }
  const target = await getMembership(organizationId, newOwnerUserId)
  if (target?.status !== 'ACTIVE') {
    throw apiError('ORGANIZATION_MEMBERSHIP_NOT_ACTIVE')
  }
  const adminRole = (await listRolesByOrganization(organizationId)).find(
    (role) => role.defaultRoleKey === ADMIN_DEFAULT_ROLE_KEY,
  )
  if (!adminRole) {
    throw new Error('the organization has lost its Admin default role')
  }
  const now = new Date().toISOString()
  const formerOwnerRole: TransactItem[] =
    membership?.roleId === adminRole.id
      ? []
      : [buildMembershipUpdate(organizationId, callerId, { roleId: adminRole.id }, 'ACTIVE')]
  await sendTransaction(
    [
      buildOwnershipTransfer(organizationId, callerId, newOwnerUserId, now),
      buildMembershipStatusCheck(organizationId, newOwnerUserId, 'ACTIVE'),
      ...formerOwnerRole,
      buildAuditTransactItem(
        {
          authorUserId: callerId,
          eventCode: 'ORGANIZATION_OWNERSHIP_TRANSFERRED',
          newValue: newOwnerUserId,
          previousValue: callerId,
          targetRecordId: organizationId,
          targetRecordType: 'Organization',
        },
        now,
      ),
    ],
    'ORGANIZATION_MEMBERSHIP_CHANGED',
  )
  return { membershipStatus: 'ACTIVE', organizationId, outcome: 'APPLIED' } as const
}
