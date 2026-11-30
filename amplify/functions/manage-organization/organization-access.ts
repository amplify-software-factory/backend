/**
 * The read every organization operation makes first: the caller's authority over one organization.
 *
 * WARNING: `organizationId` is an argument, so a caller may name an organization they do not belong to. This check is
 * the gate. A caller with no active membership gets `ORGANIZATION_NOT_FOUND`, the same as for an organization that
 * does not exist, so a refusal never confirms that an organization exists.
 */
import type { OrganizationAuthority } from '../../data/enum-values'
import { apiError } from '../shared/api-error'
import {
  type CallerAuthority,
  hasAuthority,
  resolveOrganizationAuthority,
} from './authority-policy'
import { getMembership, type MembershipRecord } from './membership-store'
import { getOrganizationRole, type OrganizationRoleRecord } from './organization-role-store'
import { getOrganization, type OrganizationRecord } from './organization-store'

export interface CallerAuthorityContext {
  authority: CallerAuthority
  membership: MembershipRecord | undefined
  organization: OrganizationRecord | undefined
  /** Read only for an active membership. */
  role: OrganizationRoleRecord | undefined
}

/** The caller's authority over one organization. Never refuses: `NONE` is the answer for a stranger. */
export async function readCallerAuthority(
  organizationId: string,
  callerId: string,
): Promise<CallerAuthorityContext> {
  const [organization, membership] = await Promise.all([
    getOrganization(organizationId),
    getMembership(organizationId, callerId),
  ])
  const role =
    organization && membership?.roleId && membership.status === 'ACTIVE'
      ? await getOrganizationRole(membership.roleId)
      : undefined
  const authority = resolveOrganizationAuthority({ callerId, membership, organization, role })
  return { authority, membership, organization, role }
}

interface RequireOptions {
  /** Reads and the owner's reactivate and delete work on an organization that is not `ACTIVE`. */
  allowInactiveOrganization?: boolean
  /** What a stranger is told. An operation addressed by a child record's id names that record instead. */
  notFoundCode?: 'ORGANIZATION_NOT_FOUND' | 'ORGANIZATION_ROLE_NOT_FOUND'
}

/** The caller's authority, or the refusal when it does not reach `needed`. */
export async function requireCallerAuthority(
  organizationId: string,
  callerId: string,
  needed: OrganizationAuthority,
  {
    allowInactiveOrganization = false,
    notFoundCode = 'ORGANIZATION_NOT_FOUND',
  }: RequireOptions = {},
): Promise<CallerAuthorityContext & { organization: OrganizationRecord }> {
  const context = await readCallerAuthority(organizationId, callerId)
  const { authority, organization } = context
  if (authority === 'NONE' || !organization) {
    throw apiError(notFoundCode)
  }
  if (!hasAuthority(authority, needed)) {
    throw apiError(
      needed === 'OWNER' ? 'ORGANIZATION_OWNER_REQUIRED' : 'ORGANIZATION_ADMIN_REQUIRED',
    )
  }
  if (!allowInactiveOrganization && organization.status !== 'ACTIVE') {
    throw apiError('ORGANIZATION_NOT_ACTIVE')
  }
  return { ...context, organization }
}

/**
 * The membership an owner or admin acts on, or `ORGANIZATION_MEMBERSHIP_NOT_FOUND` when the person has none that is
 * not `REMOVED`. The owner is never a target: ownership moves only through `TRANSFER_OWNERSHIP`. Nor is the caller,
 * so an admin cannot demote, suspend or remove themselves and lock themselves out.
 */
export async function readTargetMembership(
  organization: OrganizationRecord,
  userId: string,
  callerId: string,
): Promise<MembershipRecord> {
  if (userId === callerId) {
    throw apiError('ORGANIZATION_SELF_PROTECTED')
  }
  if (organization.ownerUserId === userId) {
    throw apiError('ORGANIZATION_OWNER_PROTECTED')
  }
  const membership = await getMembership(organization.id, userId)
  if (!membership || membership.status === 'REMOVED') {
    throw apiError('ORGANIZATION_MEMBERSHIP_NOT_FOUND')
  }
  return membership
}
