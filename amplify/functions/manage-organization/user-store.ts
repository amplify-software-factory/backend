/**
 * The `User` table. Reads a member's name, photo, email and job title. Writes two things only: the invited member's
 * row, created with its membership, and `organizationId`, claimed and released with a membership.
 *
 * `organizationId` is the one-organization-per-user guard. A claim succeeds only while the field is absent, so two
 * concurrent creates or invites for one person cannot both land.
 */
import { BatchGetCommand, GetCommand } from '@aws-sdk/lib-dynamodb'
import type { UserStatus } from '../../data/enum-values'
import { apiError } from '../shared/api-error'
import { documentClient } from './document-client'
import { env } from './env'
import type { TransactItem } from './transact'

/** The `User` fields this function reads. Server-only fields are readable here by design. */
export interface UserRecord {
  cognitoUsername?: string
  email?: string
  fullName?: string
  id: string
  jobTitle?: string
  organizationId?: string
  preferredLanguage?: string
  profileImage?: { uri?: string }
  status?: UserStatus
}

const BATCH_SIZE = 100

/** One `User` row, strongly consistent, or undefined when none exists. */
export async function getUser(userId: string): Promise<UserRecord | undefined> {
  const response = await documentClient.send(
    new GetCommand({ ConsistentRead: true, Key: { id: userId }, TableName: env.USER_TABLE_NAME }),
  )
  return response.Item as UserRecord | undefined
}

/** Many `User` rows by id, keyed by id. Missing ids are absent from the map. */
export async function getUsers(userIds: readonly string[]): Promise<Map<string, UserRecord>> {
  const found = new Map<string, UserRecord>()
  for (let start = 0; start < userIds.length; start += BATCH_SIZE) {
    const chunk = userIds.slice(start, start + BATCH_SIZE)
    const response = await documentClient.send(
      new BatchGetCommand({
        RequestItems: { [env.USER_TABLE_NAME]: { Keys: chunk.map((id) => ({ id })) } },
      }),
    )
    if (Object.keys(response.UnprocessedKeys ?? {}).length > 0) {
      throw apiError('UNAVAILABLE')
    }
    for (const row of (response.Responses?.[env.USER_TABLE_NAME] ?? []) as UserRecord[]) {
      found.set(row.id, row)
    }
  }
  return found
}

/**
 * The name Cognito knows the account by: the username it was created with when the row carries one, else the
 * email an invited account was created under. Undefined when neither is known.
 */
export function getLoginName(user: UserRecord | undefined): string | undefined {
  return user?.cognitoUsername ?? user?.email
}

/** Create the invited member's row, only if no row exists for that `sub`. The record carries `organizationId`. */
export function buildUserCreate(record: Record<string, unknown>): TransactItem {
  return {
    Put: {
      ConditionExpression: 'attribute_not_exists(id)',
      Item: record,
      TableName: env.USER_TABLE_NAME,
    },
  }
}

/** Claim `organizationId` for an existing user, only while they belong to no organization. */
export function buildUserOrganizationClaim(userId: string, organizationId: string): TransactItem {
  return {
    Update: {
      ConditionExpression: 'attribute_exists(id) AND attribute_not_exists(organizationId)',
      ExpressionAttributeNames: { '#organizationId': 'organizationId' },
      ExpressionAttributeValues: { ':organizationId': organizationId },
      Key: { id: userId },
      TableName: env.USER_TABLE_NAME,
      UpdateExpression: 'SET #organizationId = :organizationId',
    },
  }
}

/** Release `organizationId` when the user's membership ends, only if it still points at this organization. */
export function buildUserOrganizationRelease(userId: string, organizationId: string): TransactItem {
  return {
    Update: {
      ConditionExpression: '#organizationId = :organizationId',
      ExpressionAttributeNames: { '#organizationId': 'organizationId' },
      ExpressionAttributeValues: { ':organizationId': organizationId },
      Key: { id: userId },
      TableName: env.USER_TABLE_NAME,
      UpdateExpression: 'REMOVE #organizationId',
    },
  }
}
