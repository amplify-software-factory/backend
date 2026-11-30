/**
 * `manageOrganization(action: SKIP_ONBOARDING)`: the owner or an admin leaves onboarding for the Command Center. A later
 * onboarding save resumes it. `COMPLETED` is final, so skipping then changes nothing.
 */
import type { Actor } from '../../shared/actor'
import { buildAuditTransactItem } from '../build-audit-transact-item'
import { requireCallerAuthority } from '../organization-access'
import { readOrganizationId } from '../organization-policy'
import { buildOrganizationUpdate } from '../organization-store'
import { sendTransaction } from '../transact'

export async function skipOnboarding(actor: Actor, args: { organizationId?: string | null }) {
  const callerId = actor.userId
  const organizationId = readOrganizationId(args.organizationId)
  const { organization } = await requireCallerAuthority(organizationId, callerId, 'ADMIN')
  const progress = organization.onboardingProgress
  if (progress?.status === 'COMPLETED') {
    return { organizationId, outcome: 'UNCHANGED' } as const
  }
  const now = new Date().toISOString()
  await sendTransaction(
    [
      buildOrganizationUpdate(organizationId, {
        onboardingProgress: { ...progress, lastSkippedAt: now, status: 'SKIPPED' },
      }),
      buildAuditTransactItem(
        {
          authorUserId: callerId,
          eventCode: 'ORGANIZATION_ONBOARDING_SKIPPED',
          targetRecordId: organizationId,
          targetRecordType: 'Organization',
        },
        now,
      ),
    ],
    'ORGANIZATION_NOT_ACTIVE',
  )
  return { organizationId, outcome: 'APPLIED' } as const
}
