/**
 * `ensureUserRecord`: create the records an account needs, or leave the ones that exist alone.
 *
 * Invoked as the `ensureUserRecord` AppSync mutation. Two records: the `User` row, and one `AuthIdentity` row per
 * federated provider subject. Each is its own conditional write, so an existing record does not stop the check for
 * the others.
 *
 * Idempotent: the client calls it after sign-up and again whenever a read comes back empty, so the repair path and
 * the creation path are the same code.
 *
 * WARNING: there are no arguments. `userId` is the token's `sub`, so a caller can only create their own rows.
 *
 * A failed `User` write throws, which AppSync returns as a GraphQL error. A failed `AuthIdentity` write is logged and
 * the call continues, because the identity rows are evidence rather than something the caller needs.
 *
 * After the records are ensured, an invited member's membership moves from `INVITED` to `ACTIVE`, and the caller's
 * organization id is returned (null when they have none). The `userCreated` flag stays false for an invited member,
 * because their `User` row already exists: the client checks legal acceptances, not this flag, to decide on consent.
 *
 * The email and name come from the token when it carries them. The access token AppSync receives from the web
 * client carries neither, so they are read from Cognito, and only while the `User` row lacks an email: once set,
 * a sign-in costs no Cognito call. A row created without one gets it filled, never overwritten.
 *
 * Env vars: see `../env.ts`.
 */
import type { AppSyncIdentityCognito } from 'aws-lambda'
import type { Actor } from '../../shared/actor'
import { buildUserRecord } from '../../shared/build-user-record'
import type { RouteRequest } from '../../shared/serve-route'
import { activateInvitedMembership } from '../activate-invited-membership'
import { type CognitoProfile, getCognitoProfile } from '../cognito-store'
import { ensureRecords, type RecordPlan } from '../ensure-records'
import { env } from '../env'
import { readAuthIdentityRows } from '../read-auth-identity-rows'
import { fillMissingUserEmail, getUserEmailState } from '../user-store'

// Best effort: a missing email must not block sign-in. The next call retries while the row still lacks one.
async function bestEffort<T>(label: string, fallback: T, run: () => Promise<T>): Promise<T> {
  try {
    return await run()
  } catch (error) {
    console.error(`could not ${label}`, {
      errorName: error instanceof Error ? error.name : 'unknown',
    })
    return fallback
  }
}

function readClaimText(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined
  }
  const trimmed = value.trim()
  return trimmed === '' ? undefined : trimmed
}

export async function ensureUserRecord(
  actor: Actor,
  _args: unknown,
  request: RouteRequest,
): Promise<{ organizationId: string | null; userCreated: boolean; userId: string }> {
  const identity = request.identity as AppSyncIdentityCognito
  const userId = actor.userId
  const createdAt = new Date().toISOString()
  const claims = identity.claims ?? {}
  const username = typeof identity.username === 'string' ? identity.username : undefined
  const tokenEmail = readClaimText(claims.email)?.toLowerCase()
  const userRow = await getUserEmailState(userId)
  const cognitoProfile: CognitoProfile =
    !userRow.hasEmail && tokenEmail === undefined && username !== undefined
      ? await bestEffort('read the Cognito profile', {}, () => getCognitoProfile(username))
      : {}
  const email = tokenEmail ?? cognitoProfile.email
  const fullName = readClaimText(claims.name) ?? cognitoProfile.fullName
  const plans: RecordPlan[] = [
    {
      items: [
        buildUserRecord({
          cognitoUsername: username,
          createdAt,
          ...(email === undefined ? {} : { email }),
          ...(fullName === undefined ? {} : { fullName }),
          userId,
        }),
      ],
      label: 'user',
      required: true,
      tableName: env.USER_TABLE_NAME,
    },
    {
      items: readAuthIdentityRows({
        createdAt,
        identitiesAttribute: identity.claims?.identities as string | readonly unknown[] | undefined,
        userId,
      }),
      label: 'authIdentity',
      required: false,
      tableName: env.AUTH_IDENTITY_TABLE_NAME,
    },
  ]
  const summary = await ensureRecords(plans, userId)
  const emailFilled =
    userRow.exists && !userRow.hasEmail && email !== undefined
      ? await bestEffort('fill the missing email', false, () =>
          fillMissingUserEmail(userId, email, createdAt),
        )
      : false
  const organizationId = await activateInvitedMembership(userId, createdAt)
  console.log('account records ensured', {
    emailFilled,
    environment: env.ENVIRONMENT,
    userId,
    ...summary,
  })
  return { organizationId, userCreated: summary.user === 'CREATED', userId }
}
