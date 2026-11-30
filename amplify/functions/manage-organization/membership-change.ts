/**
 * The two halves of a change to one member: the data, committed with its audit entry, and the Cognito account call
 * that follows it.
 */
import type { OrganizationMembershipStatus } from '../../data/enum-values'
import { type AuditDetails, buildAuditTransactItem } from './build-audit-transact-item'
import { buildMembershipUpdate, type MembershipRecord } from './membership-store'
import { sendTransaction, type TransactItem } from './transact'

interface MembershipChange {
  attributes: Partial<MembershipRecord>
  audit: AuditDetails
  expectedStatus: OrganizationMembershipStatus
  /** Further items that must land with the change, such as releasing `User.organizationId`. */
  extraItems?: TransactItem[]
  organizationId: string
  userId: string
}

/** Write the change and its audit entry in one transaction, only while the membership is still `expectedStatus`. */
export async function writeMembershipChange({
  attributes,
  audit,
  expectedStatus,
  extraItems = [],
  organizationId,
  userId,
}: MembershipChange): Promise<void> {
  const now = new Date().toISOString()
  await sendTransaction(
    [
      buildMembershipUpdate(organizationId, userId, attributes, expectedStatus),
      ...extraItems,
      buildAuditTransactItem(audit, now),
    ],
    'ORGANIZATION_MEMBERSHIP_CHANGED',
  )
}

/**
 * Run the account call after the data change committed. A failure is logged and swallowed on purpose: the data is
 * the truth, and it already refuses the member.
 */
export async function runAccountCallAfterCommit(
  membershipId: string,
  accountCall: () => Promise<void>,
): Promise<void> {
  try {
    await accountCall()
  } catch (error) {
    console.error('membership change committed but the account call failed', {
      error: error instanceof Error ? error.message : 'unknown',
      membershipId,
    })
  }
}
