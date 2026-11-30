/**
 * manage-organization: organizations, their members and roles, as owners and admins manage them, and the reads
 * members make about their organization. A removable feature spreads its own routes at the end of each table.
 *
 * Authority is decided in `organization-access.ts` from three rows: the organization, the caller's membership and the
 * caller's role. Each operation names the authority it needs and refuses everyone else.
 */
import type { Context } from 'aws-lambda'
import type { ManageRoute, RouteTable } from '../shared/serve-route'
import { serveRoute } from '../shared/serve-route'
import { changeOrganizationMemberRole } from './actions/change-organization-member-role'
import { completeOnboarding } from './actions/complete-onboarding'
import { createOrganization } from './actions/create-organization'
import { createOrganizationRole } from './actions/create-organization-role'
import { deactivateOrganization } from './actions/deactivate-organization'
import { deleteOrganization } from './actions/delete-organization'
import { deleteOrganizationRole } from './actions/delete-organization-role'
import { inviteOrganizationMember } from './actions/invite-organization-member'
import { listOrganizationMembers } from './actions/list-organization-members'
import { listOrganizationRoles } from './actions/list-organization-roles'
import { reactivateOrganization } from './actions/reactivate-organization'
import { readOrganization } from './actions/read-organization'
import { removeOrganizationMember } from './actions/remove-organization-member'
import { resendOrganizationInvitation } from './actions/resend-organization-invitation'
import { skipOnboarding } from './actions/skip-onboarding'
import { suspendOrganizationMember } from './actions/suspend-organization-member'
import { transferOrganizationOwnership } from './actions/transfer-organization-ownership'
import { unsuspendOrganizationMember } from './actions/unsuspend-organization-member'
import { updateOrganization } from './actions/update-organization'
import { updateOrganizationRole } from './actions/update-organization-role'

const manageOrganizationActions = {
  COMPLETE_ONBOARDING: {
    accepts: [],
    callers: ['user'],
    run: completeOnboarding,
  },
  DEACTIVATE: { accepts: [], callers: ['user'], run: deactivateOrganization },
  DELETE: { accepts: [], callers: ['user'], run: deleteOrganization },
  INVITE_MEMBER: {
    accepts: ['email', 'fullName', 'roleId'],
    callers: ['user'],
    run: inviteOrganizationMember,
  },
  REACTIVATE: { accepts: [], callers: ['user'], run: reactivateOrganization },
  SKIP_ONBOARDING: { accepts: [], callers: ['user'], run: skipOnboarding },
  TRANSFER_OWNERSHIP: {
    accepts: ['newOwnerUserId'],
    callers: ['user'],
    run: transferOrganizationOwnership,
  },
} satisfies ManageRoute['actions']

const manageOrganizationMemberActions = {
  CHANGE_ROLE: { accepts: ['roleId'], callers: ['user'], run: changeOrganizationMemberRole },
  REMOVE: { accepts: [], callers: ['user'], run: removeOrganizationMember },
  RESEND_INVITATION: { accepts: [], callers: ['user'], run: resendOrganizationInvitation },
  SUSPEND: { accepts: [], callers: ['user'], run: suspendOrganizationMember },
  UNSUSPEND: { accepts: [], callers: ['user'], run: unsuspendOrganizationMember },
} satisfies ManageRoute['actions']

const manageOrganizationRoleActions = {
  DELETE: { accepts: [], callers: ['user'], run: deleteOrganizationRole },
} satisfies ManageRoute['actions']

const routes = {
  createOrganization: { callers: ['user'], run: createOrganization },
  createOrganizationRole: { callers: ['user'], run: createOrganizationRole },
  listOrganizationMembers: { callers: ['user'], run: listOrganizationMembers },
  listOrganizationRoles: { callers: ['user'], run: listOrganizationRoles },
  manageOrganization: { actions: manageOrganizationActions },
  manageOrganizationMember: { actions: manageOrganizationMemberActions },
  manageOrganizationRole: { actions: manageOrganizationRoleActions },
  readOrganization: { callers: ['user'], run: readOrganization },
  updateOrganization: { callers: ['user'], run: updateOrganization },
  updateOrganizationRole: { callers: ['user'], run: updateOrganizationRole },
} satisfies RouteTable

export const handler = (event: unknown, context: Context): Promise<unknown> =>
  serveRoute({ context, event, lambdaName: 'manage-organization', routes })
