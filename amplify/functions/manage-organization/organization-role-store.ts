/**
 * The `OrganizationRole` table: the only file that names it. A role is hard-deleted, the one place this Lambda
 * deletes a row: a role has no history worth keeping, and its audit entry records the deletion.
 */
import { GetCommand, QueryCommand } from '@aws-sdk/lib-dynamodb'
import type { ApprovalAbility, RoleBaseLevel, RoleCapability } from '../../data/enum-values'
import { buildUpdateCommand } from '../shared/build-update-command'
import { documentClient } from './document-client'
import { env } from './env'
import type { RoleFeatureGrant } from './role-policy'
import type { TransactItem } from './transact'

export interface OrganizationRoleRecord {
  approvalAbilities: ApprovalAbility[]
  baseLevel: RoleBaseLevel
  capabilities: RoleCapability[]
  createdAt: string
  defaultRoleKey: string | null
  featureAccess: RoleFeatureGrant[]
  id: string
  name: string
  organizationId: string
  updatedAt: string
}

/** An organization has a few default roles and a handful of custom ones, so a few pages always suffice. */
const MAX_ROLE_PAGES = 5

/** One role, strongly consistent, or undefined when none exists. */
export async function getOrganizationRole(
  roleId: string,
): Promise<OrganizationRoleRecord | undefined> {
  const response = await documentClient.send(
    new GetCommand({
      ConsistentRead: true,
      Key: { id: roleId },
      TableName: env.ORGANIZATION_ROLE_TABLE_NAME,
    }),
  )
  return response.Item as OrganizationRoleRecord | undefined
}

/** Every role of one organization, through `OrganizationIdIndex`. */
export async function listRolesByOrganization(
  organizationId: string,
): Promise<OrganizationRoleRecord[]> {
  const roles: OrganizationRoleRecord[] = []
  let startKey: Record<string, unknown> | undefined
  for (let page = 0; page < MAX_ROLE_PAGES; page += 1) {
    const response = await documentClient.send(
      new QueryCommand({
        ExclusiveStartKey: startKey,
        ExpressionAttributeValues: { ':organizationId': organizationId },
        IndexName: 'OrganizationIdIndex',
        KeyConditionExpression: 'organizationId = :organizationId',
        TableName: env.ORGANIZATION_ROLE_TABLE_NAME,
      }),
    )
    roles.push(...((response.Items ?? []) as OrganizationRoleRecord[]))
    if (!response.LastEvaluatedKey) {
      return roles
    }
    startKey = response.LastEvaluatedKey
  }
  throw new Error('an organization has more roles than the list reads')
}

/** Create a role, only if its id is free. */
export function buildOrganizationRoleCreate(record: OrganizationRoleRecord): TransactItem {
  return {
    Put: {
      ConditionExpression: 'attribute_not_exists(id)',
      Item: record,
      TableName: env.ORGANIZATION_ROLE_TABLE_NAME,
    },
  }
}

/** Set fields on a role. The role must exist. */
export function buildOrganizationRoleUpdate(
  roleId: string,
  attributes: Partial<OrganizationRoleRecord>,
): TransactItem {
  const command = buildUpdateCommand({
    attributes,
    condition: 'EXISTS',
    id: roleId,
    tableName: env.ORGANIZATION_ROLE_TABLE_NAME,
  })
  return { Update: command.input as NonNullable<TransactItem['Update']> }
}

/** Delete a role. The caller has already checked that no member holds it. */
export function buildOrganizationRoleDelete(roleId: string): TransactItem {
  return {
    Delete: {
      ConditionExpression: 'attribute_exists(id)',
      Key: { id: roleId },
      TableName: env.ORGANIZATION_ROLE_TABLE_NAME,
    },
  }
}
