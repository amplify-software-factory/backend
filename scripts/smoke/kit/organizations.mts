import { ROLE_FEATURES } from '../../../amplify/data/enum-values'
import type { Human } from './actors.mts'
import { check, dataOf } from './checks.mts'
import type { SuiteContext } from './suite.mts'

const BY_ORGANIZATION_ID = { key: 'organizationId', name: 'OrganizationIdIndex' }

/** Every `RoleFeature` once, at `level`: the shape `createOrganizationRole` requires. */
export function buildFeatureAccess(level: 'EDIT' | 'NO_ACCESS' | 'VIEW') {
  return ROLE_FEATURES.map((feature) => ({ feature, level }))
}

// Audit entries are kept on cleanup, by design.
function deleteOrganizationRowsAtCleanup(context: SuiteContext, organizationId: string): void {
  const { ledger } = context
  ledger.deleteRows('Organization', [organizationId])
  for (const model of ['OrganizationMembership', 'OrganizationRole']) {
    ledger.deleteRowsWhere(model, BY_ORGANIZATION_ID, organizationId)
  }
}

/** Create an organization owned by `owner`, with its rows registered for cleanup. Null when the call failed. */
export async function createOrganizationFor(
  context: SuiteContext,
  owner: Human,
  name: string,
): Promise<string | null> {
  const created = dataOf(
    `createOrganization ${name}`,
    await context.gql<{ createOrganization: { organizationId: string } }>(
      owner.jwt,
      'mutation ($name: String!) { createOrganization(name: $name) { organizationId } }',
      { name },
    ),
  )
  const organizationId = created?.createOrganization.organizationId ?? null
  if (organizationId) {
    deleteOrganizationRowsAtCleanup(context, organizationId)
  }
  check(`createOrganization ${name} returns an id`, organizationId !== null, created)
  return organizationId
}

export interface RoleSummary {
  defaultRoleKey: string | null
  id: string
  memberCount: number
  name: string
}

export async function listRoles(
  context: SuiteContext,
  caller: Human,
  organizationId: string,
): Promise<RoleSummary[]> {
  const listed = dataOf(
    'listOrganizationRoles',
    await context.gql<{ listOrganizationRoles: RoleSummary[] }>(
      caller.jwt,
      `query ($organizationId: ID!) {
        listOrganizationRoles(organizationId: $organizationId) { defaultRoleKey id memberCount name }
      }`,
      { organizationId },
    ),
  )
  return listed?.listOrganizationRoles ?? []
}
