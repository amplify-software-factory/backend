/**
 * `manageOrganizationMember(action: REMOVE)`: end a person's membership. The row stays `REMOVED`, so the UI can show
 * *Former member*, and a later invitation reuses it. The person's `User.organizationId` is released in the same
 * transaction, so they may join or create another organization.
 *
 * The change commits first, with its audit entry. The Cognito account is then signed out everywhere and left (or put
 * back, after a suspension) able to sign in: the account is free again, to create an organization or accept another
 * organization's invitation (spec-organization-and-roles).
 */
import type { Actor } from '../../shared/actor'
import { setSignInEnabled, signOutEverywhere } from '../cognito-store'
import { runAccountCallAfterCommit, writeMembershipChange } from '../membership-change'
import { readTargetMembership, requireCallerAuthority } from '../organization-access'
import { readOrganizationId } from '../organization-policy'
import { buildUserOrganizationRelease, getLoginName, getUser } from '../user-store'

interface MemberArgs {
  organizationId?: string | null
  userId: string
}

export async function removeOrganizationMember(actor: Actor, args: MemberArgs) {
  const callerId = actor.userId
  const organizationId = readOrganizationId(args.organizationId)
  const { organization } = await requireCallerAuthority(organizationId, callerId, 'ADMIN')
  const membership = await readTargetMembership(organization, args.userId, callerId)
  const login = getLoginName(await getUser(args.userId))
  const now = new Date().toISOString()
  // Prep for the future: the work a removed member leaves behind is not modelled yet. Reassigning it belongs here
  // when a product feature owns such work.
  await writeMembershipChange({
    attributes: { removedAt: now, status: 'REMOVED' },
    audit: {
      authorUserId: callerId,
      eventCode: 'ORGANIZATION_MEMBERSHIP_REMOVED',
      newValue: 'REMOVED',
      previousValue: membership.status,
      targetRecordId: membership.id,
      targetRecordType: 'OrganizationMembership',
    },
    expectedStatus: membership.status,
    extraItems: [buildUserOrganizationRelease(args.userId, organizationId)],
    organizationId,
    userId: args.userId,
  })
  if (login) {
    await runAccountCallAfterCommit(membership.id, async () => {
      await signOutEverywhere(login)
      await setSignInEnabled(login, true)
    })
  }
  return {
    membershipStatus: 'REMOVED',
    organizationId,
    outcome: 'APPLIED',
    roleId: membership.roleId,
    userId: args.userId,
  } as const
}
