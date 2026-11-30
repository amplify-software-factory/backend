/**
 * The `User` row a new account starts from. Used by `ensure-user-record` for self sign-up and by `manage-organization`
 * when an admin invites a member.
 *
 * Pure, so the field list is testable.
 *
 * WARNING: Amplify applies `.default(...)` in the AppSync resolver, not in DynamoDB. This function writes the table
 * directly, so a defaulted field omitted here is absent on the row. Every schema default is therefore repeated here,
 * and `__tests__/build-user-record.test.ts` fails if a default in `identity-models.ts` is missing from this file.
 */
import type { UserStatus } from '../../data/enum-values'

interface BuildUserRecordProps {
  /** Cognito's own username, when the token carries one. */
  cognitoUsername: string | undefined
  createdAt: string
  /** The sign-in email, lowercased. Copied from Cognito; omitted when the token has none. */
  email?: string
  /** The name an admin entered for an invited member. Omitted for self sign-up, where the owner sets it later. */
  fullName?: string
  /** Set for an invited member: the organization the invitation claims for them. */
  organizationId?: string
  /** The Cognito pool `sub`, which is `User.id`. */
  userId: string
}

/** Every `User` field whose schema default is `0`. */
export const ZERO_DEFAULT_FIELDS = ['unreadNotificationCount'] as const

/**
 * Build the row. The caller owns the timestamp, so the same instant lands on `createdAt` and `updatedAt`.
 */
export function buildUserRecord({
  cognitoUsername,
  createdAt,
  email,
  fullName,
  organizationId,
  userId,
}: BuildUserRecordProps): Record<string, unknown> {
  const status: UserStatus = 'ACTIVE'
  return {
    createdAt,
    id: userId,
    status,
    updatedAt: createdAt,
    ...Object.fromEntries(ZERO_DEFAULT_FIELDS.map((field) => [field, 0])),
    ...(cognitoUsername === undefined ? {} : { cognitoUsername }),
    ...(email === undefined ? {} : { email }),
    ...(fullName === undefined ? {} : { fullName }),
    ...(organizationId === undefined ? {} : { organizationId }),
  }
}
