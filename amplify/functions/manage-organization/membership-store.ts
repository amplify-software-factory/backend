/**
 * The `OrganizationMembership` table: the only file that names it. A membership's id is
 * `${organizationId}#${userId}`, so one person has at most one row per organization.
 *
 * A removed member's row stays, so the UI can show *Former member*. A re-invite reuses it.
 */
import { GetCommand, QueryCommand } from '@aws-sdk/lib-dynamodb'
import type { OrganizationMembershipStatus } from '../../data/enum-values'
import { buildUpdateCommand } from '../shared/build-update-command'
import { documentClient } from './document-client'
import { env } from './env'
import type { TransactItem } from './transact'

export interface MembershipRecord {
  createdAt: string
  id: string
  invitedAt?: string
  invitedByUserId?: string
  organizationId: string
  removedAt?: string | null
  roleId: string
  status: OrganizationMembershipStatus
  updatedAt: string
  userId: string
}

/** The most rows one organization may hold, removed members included. */
export const MAX_MEMBERSHIPS = 200

// Above MAX_MEMBERSHIPS: two invitations at once can pass the seat check together, and an organization one row over
// must still list, delete and manage roles.
const MAX_MEMBERSHIP_ROWS_READ = 250

export function buildMembershipId(organizationId: string, userId: string): string {
  return `${organizationId}#${userId}`
}

/** One person's membership in one organization, strongly consistent, or undefined. */
export async function getMembership(
  organizationId: string,
  userId: string,
): Promise<MembershipRecord | undefined> {
  const response = await documentClient.send(
    new GetCommand({
      ConsistentRead: true,
      Key: { id: buildMembershipId(organizationId, userId) },
      TableName: env.ORGANIZATION_MEMBERSHIP_TABLE_NAME,
    }),
  )
  return response.Item as MembershipRecord | undefined
}

/**
 * Every membership of one organization, removed ones included, through `OrganizationIdIndex`. More than
 * `MAX_MEMBERSHIP_ROWS_READ` rows is refused rather than read.
 */
export async function listMembershipsByOrganization(
  organizationId: string,
): Promise<MembershipRecord[] | 'OVER_LIMIT'> {
  const rows: MembershipRecord[] = []
  let startKey: Record<string, unknown> | undefined
  do {
    const response = await documentClient.send(
      new QueryCommand({
        ExclusiveStartKey: startKey,
        ExpressionAttributeValues: { ':organizationId': organizationId },
        IndexName: 'OrganizationIdIndex',
        KeyConditionExpression: 'organizationId = :organizationId',
        TableName: env.ORGANIZATION_MEMBERSHIP_TABLE_NAME,
      }),
    )
    rows.push(...((response.Items ?? []) as MembershipRecord[]))
    if (rows.length > MAX_MEMBERSHIP_ROWS_READ) {
      return 'OVER_LIMIT'
    }
    startKey = response.LastEvaluatedKey
  } while (startKey)
  return rows
}

/** Create a membership, only if its row does not already exist. */
export function buildMembershipCreate(record: MembershipRecord): TransactItem {
  return {
    Put: {
      ConditionExpression: 'attribute_not_exists(id)',
      Item: record,
      TableName: env.ORGANIZATION_MEMBERSHIP_TABLE_NAME,
    },
  }
}

/** Set fields on a membership, only while its status is still `expectedStatus`. */
export function buildMembershipUpdate(
  organizationId: string,
  userId: string,
  attributes: Partial<MembershipRecord>,
  expectedStatus: OrganizationMembershipStatus,
): TransactItem {
  const command = buildUpdateCommand({
    attributes,
    condition: { existingStatus: expectedStatus },
    id: buildMembershipId(organizationId, userId),
    tableName: env.ORGANIZATION_MEMBERSHIP_TABLE_NAME,
  })
  return { Update: command.input as NonNullable<TransactItem['Update']> }
}

/** Fail the transaction unless the membership still has `expectedStatus`. Writes nothing. */
export function buildMembershipStatusCheck(
  organizationId: string,
  userId: string,
  expectedStatus: OrganizationMembershipStatus,
): TransactItem {
  return {
    ConditionCheck: {
      ConditionExpression: '#status = :expectedStatus',
      ExpressionAttributeNames: { '#status': 'status' },
      ExpressionAttributeValues: { ':expectedStatus': expectedStatus },
      Key: { id: buildMembershipId(organizationId, userId) },
      TableName: env.ORGANIZATION_MEMBERSHIP_TABLE_NAME,
    },
  }
}

/** End one live membership: `REMOVED`, with `removedAt`. Refuses a row that is already `REMOVED`. */
export function buildMembershipRemoval(
  organizationId: string,
  userId: string,
  now: string,
): TransactItem {
  return {
    Update: {
      ConditionExpression: '#status <> :removed',
      ExpressionAttributeNames: {
        '#removedAt': 'removedAt',
        '#status': 'status',
        '#updatedAt': 'updatedAt',
      },
      ExpressionAttributeValues: { ':now': now, ':removed': 'REMOVED' },
      Key: { id: buildMembershipId(organizationId, userId) },
      TableName: env.ORGANIZATION_MEMBERSHIP_TABLE_NAME,
      UpdateExpression: 'SET #status = :removed, #removedAt = :now, #updatedAt = :now',
    },
  }
}
