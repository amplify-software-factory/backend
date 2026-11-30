/** `manageOrganization(action: REACTIVATE)`: the owner brings a deactivated organization back. */
import type { Actor } from '../../shared/actor'
import { changeOrganizationStatus } from '../organization-status-change'

export async function reactivateOrganization(
  actor: Actor,
  args: { organizationId?: string | null },
) {
  const { organization, outcome } = await changeOrganizationStatus(actor, args.organizationId, {
    auditEventCode: 'ORGANIZATION_REACTIVATED',
    from: ['DEACTIVATED'],
    to: 'ACTIVE',
  })
  return { organizationId: organization.id, outcome }
}
