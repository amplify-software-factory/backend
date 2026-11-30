/**
 * `manageOrganization(action: DELETE)`: the owner deletes the organization. Sets `DELETED`, then ends every live
 * membership and releases each person's `User.organizationId`, so the former owner and members may join or create
 * another organization. A suspended member's sign-in, blocked by the suspension, is enabled again: their account is
 * free too.
 *
 * Memberships end in chunks, the owner's last: while the owner's row is still `ACTIVE`, the owner can run the call
 * again, so a retry after a partial failure finishes the job. A repeat on a deleted organization does exactly that.
 *
 * Prep for the future: the data purge (tasks, files, chats) runs in a later session, so those rows stay until it does.
 */
import type { Actor } from '../../shared/actor'
import { apiError } from '../../shared/api-error'
import { setSignInEnabled } from '../cognito-store'
import { runAccountCallAfterCommit } from '../membership-change'
import {
  buildMembershipRemoval,
  listMembershipsByOrganization,
  type MembershipRecord,
} from '../membership-store'
import { changeOrganizationStatus } from '../organization-status-change'
import { sendTransaction } from '../transact'
import { buildUserOrganizationRelease, getLoginName, getUser } from '../user-store'

/** Two items per member (the membership and the user), within DynamoDB's 100-item transaction cap. */
const MEMBERS_PER_TRANSACTION = 50

function ownerLast(ownerUserId: string) {
  return (a: MembershipRecord, b: MembershipRecord) =>
    Number(a.userId === ownerUserId) - Number(b.userId === ownerUserId)
}

async function endMemberships(organizationId: string, ownerUserId: string): Promise<void> {
  const memberships = await listMembershipsByOrganization(organizationId)
  if (memberships === 'OVER_LIMIT') {
    throw apiError('ORGANIZATION_MEMBERSHIP_LIMIT_REACHED')
  }
  const live = memberships
    .filter((membership) => membership.status !== 'REMOVED')
    .sort(ownerLast(ownerUserId))
  const now = new Date().toISOString()
  for (let start = 0; start < live.length; start += MEMBERS_PER_TRANSACTION) {
    const chunk = live.slice(start, start + MEMBERS_PER_TRANSACTION)
    await sendTransaction(
      chunk.flatMap((membership) => [
        buildMembershipRemoval(organizationId, membership.userId, now),
        buildUserOrganizationRelease(membership.userId, organizationId),
      ]),
      'ORGANIZATION_MEMBERSHIP_CHANGED',
    )
  }
  for (const membership of live.filter((candidate) => candidate.status === 'SUSPENDED')) {
    const login = getLoginName(await getUser(membership.userId))
    if (login) {
      await runAccountCallAfterCommit(membership.id, () => setSignInEnabled(login, true))
    }
  }
}

export async function deleteOrganization(actor: Actor, args: { organizationId?: string | null }) {
  const { organization, outcome } = await changeOrganizationStatus(actor, args.organizationId, {
    auditEventCode: 'ORGANIZATION_DELETED',
    from: ['ACTIVE', 'DEACTIVATED'],
    to: 'DELETED',
  })
  await endMemberships(organization.id, organization.ownerUserId)
  return { organizationId: organization.id, outcome }
}
