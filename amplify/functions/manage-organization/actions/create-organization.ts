/**
 * `createOrganization`: one transaction creates the organization, its default roles, the owner's membership on the
 * Admin role, the owner's claim on `User.organizationId` and the audit entry.
 *
 * The claim is the one-organization-per-user guard: it succeeds only while the caller belongs to no organization, so
 * two concurrent calls cannot both land. The new organization starts `ACTIVE`, with the security policy off.
 *
 * The name is optional: nothing is required in onboarding, so an organization can start unnamed and `updateOrganization`
 * names it later.
 */
import { randomUUID } from 'node:crypto'
import type { Actor } from '../../shared/actor'
import { apiError } from '../../shared/api-error'
import { buildAuditTransactItem } from '../build-audit-transact-item'
import { ADMIN_DEFAULT_ROLE_KEY, DEFAULT_ROLES } from '../default-roles'
import { buildMembershipCreate, buildMembershipId } from '../membership-store'
import { readOrganizationName, readWebsiteUrl } from '../organization-policy'
import {
  buildOrganizationRoleCreate,
  type OrganizationRoleRecord,
} from '../organization-role-store'
import { buildOrganizationCreate, type OrganizationRecord } from '../organization-store'
import { sendTransaction, type TransactItem } from '../transact'
import { buildUserOrganizationClaim, getUser } from '../user-store'

interface CreateOrganizationArgs {
  name?: string | null
  websiteUrl?: string | null
}

function buildDefaultRoles(organizationId: string, now: string): OrganizationRoleRecord[] {
  return DEFAULT_ROLES.map((role) => ({
    approvalAbilities: [...role.approvalAbilities],
    baseLevel: role.baseLevel,
    capabilities: [...role.capabilities],
    createdAt: now,
    defaultRoleKey: role.defaultRoleKey,
    featureAccess: role.featureAccess.map((grant) => ({ ...grant })),
    id: randomUUID(),
    name: role.name,
    organizationId,
    updatedAt: now,
  }))
}

/** A blank or omitted name leaves the organization unnamed: onboarding requires nothing. */
function readOptionalName(raw: string | null | undefined): string | undefined {
  return raw?.trim() ? readOrganizationName(raw) : undefined
}
/** The caller must exist and belong to no organization; an account is in at most one. */
async function requireCallerWithoutOrganization(callerId: string): Promise<void> {
  const caller = await getUser(callerId)
  if (!caller) {
    throw apiError('USER_NOT_FOUND')
  }
  if (caller.organizationId) {
    throw apiError('USER_ALREADY_IN_ORGANIZATION')
  }
}

function buildCreationItems(input: CreationInput): TransactItem[] {
  const { callerId, fields, now, organizationId } = input
  const roles = buildDefaultRoles(organizationId, now)
  const adminRole = roles.find((role) => role.defaultRoleKey === ADMIN_DEFAULT_ROLE_KEY)
  if (!adminRole) {
    throw new Error('the default roles have no Admin role')
  }
  return [
    buildOrganizationCreate({
      createdAt: now,
      id: organizationId,
      onboardingProgress: { status: 'NOT_STARTED' },
      ownerUserId: callerId,
      securityPolicy: { singleSignOnEnabled: false, twoFactorRequired: false },
      status: 'ACTIVE',
      updatedAt: now,
      ...fields,
    }),
    ...roles.map(buildOrganizationRoleCreate),
    buildMembershipCreate({
      createdAt: now,
      id: buildMembershipId(organizationId, callerId),
      organizationId,
      roleId: adminRole.id,
      status: 'ACTIVE',
      updatedAt: now,
      userId: callerId,
    }),
    buildUserOrganizationClaim(callerId, organizationId),
    buildAuditTransactItem(
      {
        authorUserId: callerId,
        eventCode: 'ORGANIZATION_CREATED',
        targetRecordId: organizationId,
        targetRecordType: 'Organization',
      },
      now,
    ),
  ]
}

/** The input to the creation writes: the caller, the organization fields, and one clock reading for every row. */
interface CreationInput {
  callerId: string
  /** The organization's fields from the call: only those given, so an omitted one stays absent from the row. */
  fields: Partial<OrganizationRecord>
  now: string
  organizationId: string
}

export async function createOrganization(actor: Actor, args: CreateOrganizationArgs) {
  const callerId = actor.userId
  const name = readOptionalName(args.name)
  const websiteUrl = readWebsiteUrl(args.websiteUrl)
  await requireCallerWithoutOrganization(callerId)
  const organizationId = randomUUID()
  const fields = {
    ...(name === undefined ? {} : { name }),
    ...(websiteUrl === undefined ? {} : { websiteUrl }),
  }
  const items = buildCreationItems({
    callerId,
    fields,
    now: new Date().toISOString(),
    organizationId,
  })
  await sendTransaction(items, 'USER_ALREADY_IN_ORGANIZATION')
  return { organizationId }
}
