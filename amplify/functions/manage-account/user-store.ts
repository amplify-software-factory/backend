/**
 * The `User` table: the only file in this Lambda that names it. Every write is conditional on the row existing. This
 * Lambda never creates a user; `ensure-user-record` does.
 */
import { GetCommand } from '@aws-sdk/lib-dynamodb'
import type { UserStatus } from '../../data/enum-values'
import { apiError } from '../shared/api-error'
import { buildUpdateCommand } from '../shared/build-update-command'
import { isConditionFailure } from '../shared/condition-failure'
import { documentClient } from './document-client'
import { env } from './env'
import type { NotificationPreferences } from './profile-policy'

/** The fields `updateProfile` compares against before it writes, and returns after. */
export interface UserProfile {
  fullName?: string
  jobTitle?: string
  notificationPreferences?: NotificationPreferences
  phoneNumber?: string
  preferredLanguage?: string
  profileImage?: { fileSizeBytes?: number; uri?: string }
  status?: UserStatus
  themeMode?: string
}

const PROFILE_FIELDS: readonly (keyof UserProfile)[] = [
  'fullName',
  'jobTitle',
  'notificationPreferences',
  'phoneNumber',
  'preferredLanguage',
  'profileImage',
  'status',
  'themeMode',
]

/** The user's row, strongly consistent, or null when there is none. */
export async function getUserProfile(userId: string): Promise<UserProfile | null> {
  const response = await documentClient.send(
    new GetCommand({
      ConsistentRead: true,
      ExpressionAttributeNames: Object.fromEntries(
        PROFILE_FIELDS.map((field) => [`#${field}`, field]),
      ),
      Key: { id: userId },
      ProjectionExpression: PROFILE_FIELDS.map((field) => `#${field}`).join(', '),
      TableName: env.USER_TABLE_NAME,
    }),
  )
  return (response.Item as UserProfile | undefined) ?? null
}

/** Write the given attributes in one update. A row that vanished is `USER_NOT_FOUND`: never created here. */
export async function updateUser(
  userId: string,
  attributes: Record<string, unknown>,
): Promise<void> {
  const command = buildUpdateCommand({
    attributes,
    condition: 'EXISTS',
    id: userId,
    tableName: env.USER_TABLE_NAME,
  })
  try {
    await documentClient.send(command)
  } catch (error) {
    if (isConditionFailure(error)) {
      throw apiError('USER_NOT_FOUND')
    }
    throw error
  }
}
