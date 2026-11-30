/**
 * The owner's danger zone: moving an organization between `ACTIVE`, `DEACTIVATED` and `DELETED`. Shared by the three
 * status actions, each of which names its transition.
 *
 * Only the owner may act here. Deactivate needs an active organization; reactivate and delete also work on a
 * deactivated one.
 */
import type { ActionOutcome, OrganizationStatus } from '../../data/enum-values'
import type { Actor } from '../shared/actor'
import { apiError } from '../shared/api-error'
import type { AuditEventCode } from '../shared/audit-entry'
import { buildAuditTransactItem } from './build-audit-transact-item'
import { requireCallerAuthority } from './organization-access'
import { readOrganizationId } from './organization-policy'
import { buildOrganizationStatusChange, type OrganizationRecord } from './organization-store'
import { sendTransaction } from './transact'

export interface StatusTransition {
  auditEventCode: AuditEventCode
  from: readonly OrganizationStatus[]
  to: OrganizationStatus
}

export interface StatusChangeResult {
  organization: OrganizationRecord
  outcome: ActionOutcome
}

/** Move the status, with its audit entry. Already at `to` is `UNCHANGED`; any status outside `from` is refused. */
export async function changeOrganizationStatus(
  actor: Actor,
  organizationIdArgument: string | null | undefined,
  transition: StatusTransition,
): Promise<StatusChangeResult> {
  const callerId = actor.userId
  const organizationId = readOrganizationId(organizationIdArgument)
  const { organization } = await requireCallerAuthority(organizationId, callerId, 'OWNER', {
    allowInactiveOrganization: transition.from.includes('DEACTIVATED'),
  })
  const current = organization.status
  if (current === transition.to) {
    return { organization, outcome: 'UNCHANGED' }
  }
  if (!transition.from.includes(current)) {
    throw apiError('ORGANIZATION_NOT_ACTIVE')
  }
  const now = new Date().toISOString()
  await sendTransaction(
    [
      buildOrganizationStatusChange(organizationId, current, transition.to),
      buildAuditTransactItem(
        {
          authorUserId: callerId,
          eventCode: transition.auditEventCode,
          newValue: transition.to,
          previousValue: current,
          targetRecordId: organizationId,
          targetRecordType: 'Organization',
        },
        now,
      ),
    ],
    'ORGANIZATION_NOT_ACTIVE',
  )
  return { organization, outcome: 'APPLIED' }
}
