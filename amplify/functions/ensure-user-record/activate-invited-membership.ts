/**
 * Move the caller's invitation from `INVITED` to `ACTIVE` on their first sign-in, and report their organization.
 *
 * A member's password is set after an admin invites them, so this is the first call that sees them as a signed-in
 * user. A Cognito trigger cannot make this write: `pre-sign-up` runs before the data stack's tables are reachable from
 * the auth stack, so the activation waits for the client's first `ensureUserRecord` call.
 *
 * An invitation is accepted only while its organization is `ACTIVE`. A failed activation is logged and the call still
 * succeeds: the membership stays `INVITED` until the next call, and the organization is still returned.
 */
import { randomUUID } from 'node:crypto'
import { buildAuditEntryItem } from '../shared/audit-entry'
import { isConditionFailure } from '../shared/condition-failure'
import { activateInvitation, getMembership, type MembershipRecord } from './membership-store'
import { getOrganizationStatus } from './organization-store'
import { getUserOrganizationId } from './user-store'

/** @returns the organization the caller belongs to, or null when they have none. */
export async function activateInvitedMembership(
  userId: string,
  now: string,
): Promise<string | null> {
  const organizationId = await getUserOrganizationId(userId)
  if (!organizationId) {
    return null
  }
  const membership = await getMembership(organizationId, userId)
  if (membership?.status === 'INVITED') {
    await tryActivation(membership, userId, now)
  }
  return organizationId
}

async function tryActivation(
  invitation: MembershipRecord,
  userId: string,
  now: string,
): Promise<void> {
  try {
    if ((await getOrganizationStatus(invitation.organizationId)) === 'ACTIVE') {
      await activateInvitation(
        invitation,
        now,
        buildAcceptanceAuditItem(userId, invitation.id, now),
      )
    }
  } catch (error) {
    if (!isConditionFailure(error)) {
      console.error('ensure-user-record could not activate an invitation', {
        error: error instanceof Error ? error.message : 'unknown',
        membershipId: invitation.id,
      })
    }
  }
}

function buildAcceptanceAuditItem(
  userId: string,
  membershipId: string,
  now: string,
): Record<string, unknown> {
  return buildAuditEntryItem({
    authorType: 'USER',
    authorUserId: userId,
    createdAt: now,
    eventCode: 'ORGANIZATION_MEMBERSHIP_INVITATION_ACCEPTED',
    newId: randomUUID,
    newValue: 'ACTIVE',
    previousValue: 'INVITED',
    targetRecordId: membershipId,
    targetRecordType: 'OrganizationMembership',
  })
}
