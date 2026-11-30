/**
 * `manageOrganization(action: DEACTIVATE)`: the owner pauses the organization. Agents and automations stop, and
 * members cannot see it until the owner reactivates it.
 */
import type { Actor } from '../../shared/actor'
import { changeOrganizationStatus } from '../organization-status-change'

export async function deactivateOrganization(
  actor: Actor,
  args: { organizationId?: string | null },
) {
  const { organization, outcome } = await changeOrganizationStatus(actor, args.organizationId, {
    auditEventCode: 'ORGANIZATION_DEACTIVATED',
    from: ['ACTIVE'],
    to: 'DEACTIVATED',
  })
  return { organizationId: organization.id, outcome }
}
