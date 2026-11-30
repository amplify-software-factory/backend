/**
 * `manageOrganizationMember(action: RESEND_INVITATION)`: send the invitation again to a member who has not yet set a
 * password.
 *
 * Cognito resends only while the account waits for its first password. A reinstated member already set one, so their
 * invitation is restarted with a new temporary password. The audit entry is written after the Cognito call succeeds.
 */
import type { Actor } from '../../shared/actor'
import { apiError } from '../../shared/api-error'
import type { RouteRequest } from '../../shared/serve-route'
import { buildAuditTransactItem } from '../build-audit-transact-item'
import {
  getCognitoAccount,
  resendInvitation,
  restartInvitation,
  setSignInEnabled,
} from '../cognito-store'
import { readTargetMembership, requireCallerAuthority } from '../organization-access'
import { readOrganizationId } from '../organization-policy'
import { readInvitationContext } from '../read-invitation-context'
import { sendTransaction } from '../transact'
import { getUser } from '../user-store'

interface MemberArgs {
  organizationId?: string | null
  userId: string
}

export async function resendOrganizationInvitation(
  actor: Actor,
  args: MemberArgs,
  request: RouteRequest,
) {
  const callerId = actor.userId
  const organizationId = readOrganizationId(args.organizationId)
  const { organization } = await requireCallerAuthority(organizationId, callerId, 'ADMIN')
  const membership = await readTargetMembership(organization, args.userId, callerId)
  if (membership.status !== 'INVITED') {
    throw apiError('ORGANIZATION_MEMBERSHIP_NOT_INVITED')
  }
  const email = (await getUser(args.userId))?.email
  const account = email ? await getCognitoAccount(email) : null
  if (!email || !account) {
    throw apiError('ORGANIZATION_MEMBERSHIP_NOT_FOUND')
  }
  const invitation = await readInvitationContext(organization, callerId, request)
  // An invitation enables the account after its claim; this finishes one whose enable failed.
  await setSignInEnabled(email, true)
  if (account.status === 'FORCE_CHANGE_PASSWORD') {
    await resendInvitation(email, invitation)
  } else {
    await restartInvitation(email, invitation)
  }
  await sendTransaction(
    [
      buildAuditTransactItem(
        {
          authorUserId: callerId,
          eventCode: 'ORGANIZATION_MEMBERSHIP_INVITATION_RESENT',
          targetRecordId: membership.id,
          targetRecordType: 'OrganizationMembership',
        },
        new Date().toISOString(),
      ),
    ],
    'ORGANIZATION_MEMBERSHIP_CHANGED',
  )
  return {
    membershipStatus: 'INVITED',
    organizationId,
    outcome: 'APPLIED',
    roleId: membership.roleId,
    userId: args.userId,
  } as const
}
