/**
 * Who may act over one organization, decided from the rows the caller reads.
 *
 * Pure: no SDK, no clock, no I/O, so every guard is testable without mocking DynamoDB. A rule like "is this caller an
 * admin of this organization?" cannot live in a model authorization rule, because the answer is on other tables.
 *
 * - **OWNER**: `Organization.ownerUserId`, with an active membership.
 * - **ADMIN**: an active member whose role has base level `ADMIN`.
 * - **MEMBER**: any other active member. Can read, cannot act.
 * - **NONE**: no active membership. Never returned to a client.
 */
import type { OrganizationAuthority } from '../../data/enum-values'

export type CallerAuthority = OrganizationAuthority | 'NONE'

export interface AuthorityInput {
  callerId: string
  membership: { roleId?: string | null; status: string } | undefined
  organization: { ownerUserId: string; status: string } | undefined
  role: { baseLevel?: string } | undefined
}

const RANK: Record<CallerAuthority, number> = { ADMIN: 2, MEMBER: 1, NONE: 0, OWNER: 3 }

export function resolveOrganizationAuthority({
  callerId,
  membership,
  organization,
  role,
}: AuthorityInput): CallerAuthority {
  if (!organization || membership?.status !== 'ACTIVE') {
    return 'NONE'
  }
  if (organization.ownerUserId === callerId) {
    return 'OWNER'
  }
  if (!membership.roleId) {
    // Every membership holds a role. One without is malformed, so it carries no authority.
    return 'NONE'
  }
  return role?.baseLevel === 'ADMIN' ? 'ADMIN' : 'MEMBER'
}

/** Whether `authority` reaches `needed`: an owner reaches every level, an admin reaches `ADMIN` and `MEMBER`. */
export function hasAuthority(authority: CallerAuthority, needed: OrganizationAuthority): boolean {
  return RANK[authority] >= RANK[needed]
}

/** The authority a member's role gives, for showing a member rather than gating a caller. */
export function describeMemberAuthority(
  userId: string,
  ownerUserId: string | undefined,
  roleBaseLevel: string | undefined,
): OrganizationAuthority {
  if (userId === ownerUserId) {
    return 'OWNER'
  }
  return roleBaseLevel === 'ADMIN' ? 'ADMIN' : 'MEMBER'
}
