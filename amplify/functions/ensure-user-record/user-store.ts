/**
 * The `User` table: read for `organizationId` and for whether `email` is set, and written only to fill a missing
 * `email`. The row itself is created by `ensure-records.ts`.
 */
import { GetCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb'
import { isConditionFailure } from '../shared/condition-failure'
import { documentClient } from './document-client'
import { env } from './env'

/** The organization the user belongs to, strongly consistent, or null. */
export async function getUserOrganizationId(userId: string): Promise<string | null> {
  const response = await documentClient.send(
    new GetCommand({
      ConsistentRead: true,
      Key: { id: userId },
      ProjectionExpression: 'organizationId',
      TableName: env.USER_TABLE_NAME,
    }),
  )
  const organizationId = (response.Item as { organizationId?: unknown } | undefined)?.organizationId
  return typeof organizationId === 'string' ? organizationId : null
}

export interface UserEmailState {
  exists: boolean
  hasEmail: boolean
}

export async function getUserEmailState(userId: string): Promise<UserEmailState> {
  const response = await documentClient.send(
    new GetCommand({
      ConsistentRead: true,
      Key: { id: userId },
      ProjectionExpression: 'id, email',
      TableName: env.USER_TABLE_NAME,
    }),
  )
  const item = response.Item as { email?: unknown } | undefined
  return {
    exists: item !== undefined,
    hasEmail: typeof item?.email === 'string' && item.email !== '',
  }
}

// Fills `email` on a row created without it, and never overwrites one: Cognito stays the sign-in truth, and an
// admin's later change is not this function's to repeat.
export async function fillMissingUserEmail(
  userId: string,
  email: string,
  updatedAt: string,
): Promise<boolean> {
  try {
    await documentClient.send(
      new UpdateCommand({
        ConditionExpression: 'attribute_exists(id) AND attribute_not_exists(email)',
        ExpressionAttributeNames: { '#email': 'email', '#updatedAt': 'updatedAt' },
        ExpressionAttributeValues: { ':email': email, ':updatedAt': updatedAt },
        Key: { id: userId },
        TableName: env.USER_TABLE_NAME,
        UpdateExpression: 'SET #email = :email, #updatedAt = :updatedAt',
      }),
    )
    return true
  } catch (error) {
    if (isConditionFailure(error)) {
      return false
    }
    throw error
  }
}
