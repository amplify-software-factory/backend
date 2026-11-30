/**
 * `updateOrganization`: edit an organization's fields. Owner or admin, on an `ACTIVE` organization.
 *
 * - An omitted or `null` argument is unchanged: AppSync hands an operation's unset variables to the Lambda as `null`,
 *   and Amplify clients declare every argument. An empty value clears: `websiteUrl: ""`, `autoSignOutMinutes: 0`.
 *   `name`, `dataResidencyRegion` and the logo have no clear path.
 * - A call that carries `onboardingStep` is an onboarding save: it starts onboarding, resumes it from `SKIPPED`, and
 *   keeps the furthest step. `COMPLETED` stays final.
 * - Fields the write path derives from others are recomputed whenever a field they count changes.
 * - Concurrent saves are last-write-wins.
 *
 * One transaction writes the change and its audit entries: `ORGANIZATION_UPDATED` for the profile, and
 * `ORGANIZATION_SECURITY_POLICY_CHANGED` for the security policy, so security changes stay easy to find.
 */
import type { Actor } from '../../shared/actor'
import { isSameValue } from '../../shared/is-same-value'
import { type AuditDetails, buildAuditTransactItem } from '../build-audit-transact-item'
import { advanceOnboardingProgress, readOnboardingStep } from '../onboarding-policy'
import { requireCallerAuthority } from '../organization-access'
import {
  readDataResidencyRegion,
  readOptionalOrganizationName,
  readOrganizationId,
  readSecurityPolicyChange,
  readWebsiteUrl,
  readZoneKey,
} from '../organization-policy'
import {
  buildOrganizationUpdate,
  type OrganizationRecord,
  type SecurityPolicyRecord,
} from '../organization-store'
import { sendTransaction, type TransactItem } from '../transact'

interface UpdateOrganizationArgs {
  autoSignOutMinutes?: number | null
  dataResidencyRegion?: string | null
  logoKey?: string | null
  name?: string | null
  onboardingStep?: string | null
  organizationId?: string | null
  singleSignOnEnabled?: boolean | null
  twoFactorRequired?: boolean | null
  websiteUrl?: string | null
}
type OrganizationChanges = Partial<
  Omit<
    OrganizationRecord,
    'createdAt' | 'id' | 'ownerUserId' | 'securityPolicy' | 'status' | 'updatedAt'
  >
>
const DEFAULT_SECURITY_POLICY: SecurityPolicyRecord = {
  singleSignOnEnabled: false,
  twoFactorRequired: false,
}
function readGiven<T>(raw: unknown, read: (value: unknown) => T): T | undefined {
  return raw === undefined || raw === null ? undefined : read(raw)
}
function readProfileArguments(
  args: UpdateOrganizationArgs,
  organization: OrganizationRecord,
  now: string,
): OrganizationChanges {
  const onboardingStep = readGiven(args.onboardingStep, readOnboardingStep)
  const fields: OrganizationChanges = {
    dataResidencyRegion: readGiven(args.dataResidencyRegion, readDataResidencyRegion),
    name: readOptionalOrganizationName(args.name),
    websiteUrl: readGiven(args.websiteUrl, (raw) => readWebsiteUrl(raw) ?? null),
  }
  if (typeof args.logoKey === 'string') {
    fields.logo = { uri: readZoneKey(args.logoKey, 'profiles', 'logoKey') }
  }
  if (onboardingStep) {
    fields.onboardingProgress = advanceOnboardingProgress(
      organization.onboardingProgress,
      onboardingStep,
      now,
    )
  }
  return fields
}
function pickChangedFields(
  fields: OrganizationChanges,
  organization: OrganizationRecord,
): OrganizationChanges {
  return Object.fromEntries(
    Object.entries(fields).filter(
      ([field, value]) =>
        value !== undefined && !isSameValue(organization[field as keyof OrganizationRecord], value),
    ),
  )
}
function buildSecurityPolicy(
  args: UpdateOrganizationArgs,
  stored: SecurityPolicyRecord | undefined,
): SecurityPolicyRecord | undefined {
  const change = readSecurityPolicyChange(args)
  const current = stored ?? DEFAULT_SECURITY_POLICY
  const next = { ...current, ...change }
  return isSameValue(current, next) ? undefined : next
}
function pickFields(record: object, fields: readonly string[]): Record<string, unknown> {
  return Object.fromEntries(
    fields.map((field) => [field, (record as Record<string, unknown>)[field] ?? null]),
  )
}
interface OrganizationChange {
  callerId: string
  /** The profile changes and the fields derived from them: everything written to the row. */
  changes: OrganizationChanges
  now: string
  organization: OrganizationRecord
  /** What the caller changed: the audit entry records these. */
  profileChanges: OrganizationChanges
  securityPolicy: SecurityPolicyRecord | undefined
}
function buildChangeItems({
  callerId,
  changes,
  now,
  organization,
  profileChanges,
  securityPolicy,
}: OrganizationChange): TransactItem[] {
  const audit = (details: Pick<AuditDetails, 'eventCode' | 'newValue' | 'previousValue'>) =>
    buildAuditTransactItem(
      {
        ...details,
        authorUserId: callerId,
        targetRecordId: organization.id,
        targetRecordType: 'Organization',
      },
      now,
    )
  const changedProfileFields = Object.keys(profileChanges)
  return [
    buildOrganizationUpdate(organization.id, {
      ...changes,
      ...(securityPolicy ? { securityPolicy } : {}),
    }),
    ...(changedProfileFields.length > 0
      ? [
          audit({
            eventCode: 'ORGANIZATION_UPDATED',
            newValue: JSON.stringify(pickFields(profileChanges, changedProfileFields)),
            previousValue: JSON.stringify(pickFields(organization, changedProfileFields)),
          }),
        ]
      : []),
    ...(securityPolicy
      ? [
          audit({
            eventCode: 'ORGANIZATION_SECURITY_POLICY_CHANGED',
            newValue: JSON.stringify(securityPolicy),
            previousValue: JSON.stringify(organization.securityPolicy ?? DEFAULT_SECURITY_POLICY),
          }),
        ]
      : []),
  ]
}
export async function updateOrganization(actor: Actor, args: UpdateOrganizationArgs) {
  const callerId = actor.userId
  const organizationId = readOrganizationId(args.organizationId)
  const { organization } = await requireCallerAuthority(organizationId, callerId, 'ADMIN')
  const now = new Date().toISOString()
  const profileChanges = pickChangedFields(
    {
      ...readProfileArguments(args, organization, now),
    },
    organization,
  )
  const securityPolicy = buildSecurityPolicy(args, organization.securityPolicy)
  if (Object.keys(profileChanges).length === 0 && !securityPolicy) {
    return {
      organizationId,
      outcome: 'UNCHANGED',
    } as const
  }
  const changes: OrganizationChanges = {
    ...profileChanges,
  }
  // Prep for the future: the data residency region is stored only, so data does not move when it changes. The
  // security policy is returned to clients and not enforced server-side.
  await sendTransaction(
    buildChangeItems({ callerId, changes, now, organization, profileChanges, securityPolicy }),
    'ORGANIZATION_NOT_ACTIVE',
  )
  return {
    organizationId,
    outcome: 'APPLIED',
  } as const
}
