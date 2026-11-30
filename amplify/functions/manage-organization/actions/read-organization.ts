/**
 * `readOrganization(organizationId?)`: an organization and what the caller may do in it. Omitted means the caller's
 * own organization (`User.organizationId`); null when they belong to none.
 *
 * Any membership that is not `REMOVED` may read it, so an invited or suspended member still sees where they stand.
 * `callerAccess` carries the role's grants only for an `ACTIVE` membership. The owner gets every feature at `EDIT`
 * and every capability and approval ability. Onboarding progress, data residency and the fields a feature adds are
 * for the owner and admins only.
 */
import { APPROVAL_ABILITIES, ROLE_CAPABILITIES, ROLE_FEATURES } from '../../../data/enum-values'
import type { Actor } from '../../shared/actor'
import { apiError } from '../../shared/api-error'
import { hasAuthority } from '../authority-policy'
import { type CallerAuthorityContext, readCallerAuthority } from '../organization-access'
import { getOrganizationRole } from '../organization-role-store'
import type { OrganizationRecord } from '../organization-store'
import { getUser } from '../user-store'

const OWNER_GRANTS = {
  approvalAbilities: [...APPROVAL_ABILITIES],
  capabilities: [...ROLE_CAPABILITIES],
  featureAccess: ROLE_FEATURES.map((feature) => ({ feature, level: 'EDIT' as const })),
}

const NO_GRANTS = { approvalAbilities: [], capabilities: [], featureAccess: [] }

function readGrants({ authority, role }: CallerAuthorityContext) {
  if (authority === 'OWNER') {
    return OWNER_GRANTS
  }
  if (authority === 'NONE' || !role) {
    return NO_GRANTS
  }
  return {
    approvalAbilities: role.approvalAbilities,
    capabilities: role.capabilities,
    featureAccess: role.featureAccess,
  }
}

function buildCallerAccess(context: CallerAuthorityContext, roleName: string | null) {
  return {
    ...readGrants(context),
    authority: context.authority === 'NONE' ? null : context.authority,
    membershipStatus: context.membership?.status ?? null,
    roleBaseLevel: context.role?.baseLevel ?? null,
    roleId: context.membership?.roleId ?? null,
    roleName,
  }
}

// Owner and admin only. Other members get null, not a refusal.
function buildAdministrationFields(organization: OrganizationRecord, isOwnerOrAdmin: boolean) {
  const shown = <T>(value: T | undefined) => (isOwnerOrAdmin ? (value ?? null) : null)
  return {
    dataResidencyRegion: shown(organization.dataResidencyRegion),
    onboardingProgress: shown(organization.onboardingProgress),
  }
}

export async function readOrganization(actor: Actor, args: { organizationId?: string | null }) {
  const requestedId = args.organizationId?.trim() || undefined
  const organizationId = requestedId ?? (await getUser(actor.userId))?.organizationId
  if (!organizationId) {
    return null
  }
  const context = await readCallerAuthority(organizationId, actor.userId)
  const { authority, membership, organization } = context
  if (!organization || !membership || membership.status === 'REMOVED') {
    if (requestedId) {
      throw apiError('ORGANIZATION_NOT_FOUND')
    }
    return null
  }
  const [role, owner] = await Promise.all([
    context.role ?? (membership.roleId ? getOrganizationRole(membership.roleId) : undefined),
    getUser(organization.ownerUserId),
  ])

  return {
    ...buildAdministrationFields(organization, hasAuthority(authority, 'ADMIN')),
    callerAccess: buildCallerAccess(context, role?.name ?? null),
    logo: organization.logo ?? null,
    name: organization.name ?? null,
    organizationId: organization.id,
    ownerFullName: owner?.fullName ?? null,
    // Prep for the future: the client acts on the policy. Two-factor and auto sign-out are not enforced server-side.
    securityPolicy: organization.securityPolicy ?? null,
    status: organization.status,
    websiteUrl: organization.websiteUrl ?? null,
  }
}
