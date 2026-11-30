/**
 * `manageOrganization(action: COMPLETE_ONBOARDING)`: completes onboarding. A repeat after completion is `UNCHANGED`.
 */
import type { Actor } from '../../shared/actor'
import { buildAuditTransactItem } from '../build-audit-transact-item'
import { requireCallerAuthority } from '../organization-access'
import { readOrganizationId } from '../organization-policy'
import { buildOrganizationUpdate } from '../organization-store'
import { sendTransaction, type TransactItem } from '../transact'

interface CompleteOnboardingArgs {
  organizationId?: string | null
}

export async function completeOnboarding(actor: Actor, args: CompleteOnboardingArgs) {
  const callerId = actor.userId
  const organizationId = readOrganizationId(args.organizationId)
  const { organization } = await requireCallerAuthority(organizationId, callerId, 'ADMIN')
  const progress = organization.onboardingProgress
  const now = new Date().toISOString()
  const items: TransactItem[] = []
  if (progress?.status !== 'COMPLETED') {
    items.push(
      buildOrganizationUpdate(organizationId, {
        onboardingProgress: { ...progress, completedAt: now, status: 'COMPLETED' },
      }),
      buildAuditTransactItem(
        {
          authorUserId: callerId,
          eventCode: 'ORGANIZATION_ONBOARDING_COMPLETED',
          targetRecordId: organizationId,
          targetRecordType: 'Organization',
        },
        now,
      ),
    )
  }
  if (items.length === 0) {
    return { organizationId, outcome: 'UNCHANGED' } as const
  }
  await sendTransaction(items, 'ORGANIZATION_NOT_ACTIVE')
  return { organizationId, outcome: 'APPLIED' } as const
}
