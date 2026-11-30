import { randomBytes } from 'node:crypto'
import {
  AdminAddUserToGroupCommand,
  AdminCreateUserCommand,
  AdminDeleteUserCommand,
  AdminSetUserPasswordCommand,
  CognitoIdentityProviderClient,
  ListUsersCommand,
} from '@aws-sdk/client-cognito-identity-provider'
import {
  AuthenticationDetails,
  CognitoUser,
  CognitoUserPool,
  type ICognitoStorage,
} from 'amazon-cognito-identity-js'
import { smokeConfig } from '../smoke.config.mts'
import type { Gql } from './client.mts'
import type { Ledger } from './ledger.mts'
import type { Target } from './target.mts'
import { readSubject } from './token.mts'

export interface Human {
  email: string
  /** The ID token: the identity pool takes it as a login, and it carries the `sub` the storage rules read. */
  idToken: string
  /** The access token every AppSync call sends. */
  jwt: string
  userId: string
}

interface HumanOptions {
  /** Call `ensureUserRecord` after sign-in (default). Off for the suite whose subject is that call. */
  ensureRecords?: boolean
  /** Cognito groups to join before signing in, for a staff actor: the token carries them. */
  groups?: string[]
}

export interface Actors {
  /** A temporary person, deleted at cleanup together with the rows their account wrote. */
  createHuman: (label: string, options?: HumanOptions) => Promise<Human>
  /** Waits for creations still in flight, so cleanup never misses a human made during an abort. */
  settle: () => Promise<void>
}

// A temporary human older than this belongs to a run that died; a live run's are younger.
const STALE_AFTER_MS = 30 * 60_000
const SWEEP_MAX_PAGES = 10

class MemoryStorage implements ICognitoStorage {
  private readonly store = new Map<string, string>()

  clear(): void {
    this.store.clear()
  }

  getItem(key: string): string | null {
    return this.store.get(key) ?? null
  }

  removeItem(key: string): void {
    this.store.delete(key)
  }

  setItem(key: string, value: string): void {
    this.store.set(key, value)
  }
}

const BY_USER_ID = { key: 'userId', name: 'UserIdIndex' }

/** The rows an account leaves behind, by key or by the index that reaches them: never a scan. */
export function deleteAccountRowsAtCleanup(ledger: Ledger, userId: string): void {
  ledger.deleteRows('User', [userId])
  ledger.deleteRowsWhere('LegalAcceptance', BY_USER_ID, userId)
}

function ignoreUserNotFound(error: unknown): void {
  if ((error as { name?: string }).name !== 'UserNotFoundException') {
    throw error
  }
}

export interface Tokens {
  accessToken: string
  idToken: string
}

/** The tokens of an account whose password is permanent. */
export function signInWithPassword(target: Target, email: string, secret: string): Promise<Tokens> {
  const { auth } = target.outputs
  return new Promise<Tokens>((resolve, reject) => {
    const pool = new CognitoUserPool({
      ClientId: auth.user_pool_client_id,
      UserPoolId: auth.user_pool_id,
    })
    new CognitoUser({
      Pool: pool,
      Storage: new MemoryStorage(),
      Username: email,
    }).authenticateUser(new AuthenticationDetails({ Password: secret, Username: email }), {
      onFailure: reject,
      // The access token, as the web client's Amplify sends: it has no `email` claim, so a check here sees what
      // the backend sees in production.
      onSuccess: (session) =>
        resolve({
          accessToken: session.getAccessToken().getJwtToken(),
          idToken: session.getIdToken().getJwtToken(),
        }),
    })
  })
}

async function createAccount(
  cognito: CognitoIdentityProviderClient,
  UserPoolId: string,
  email: string,
  secret: string,
  groups: string[],
): Promise<void> {
  await cognito.send(
    new AdminCreateUserCommand({
      MessageAction: 'SUPPRESS',
      UserAttributes: [
        { Name: 'email', Value: email },
        { Name: 'email_verified', Value: 'true' },
      ],
      Username: email,
      UserPoolId,
    }),
  )
  await cognito.send(
    new AdminSetUserPasswordCommand({
      Password: secret,
      Permanent: true,
      Username: email,
      UserPoolId,
    }),
  )
  for (const GroupName of groups) {
    await cognito.send(new AdminAddUserToGroupCommand({ GroupName, Username: email, UserPoolId }))
  }
}

async function ensureRecord(gql: Gql, jwt: string, email: string, userId: string): Promise<void> {
  const ensured = await gql<{ ensureUserRecord: { userId: string } }>(
    jwt,
    'mutation { ensureUserRecord { userId } }',
  )
  if (ensured.data?.ensureUserRecord.userId !== userId) {
    throw new Error(`ensureUserRecord failed for ${email}: ${JSON.stringify(ensured.errors)}`)
  }
}

export function createActors(target: Target, gql: Gql, ledger: Ledger): Actors {
  if (target.name === 'prod') {
    console.error('❌ refusing to run: temporary accounts are not made in prod')
    process.exit(2)
  }
  const { auth } = target.outputs
  const cognito = new CognitoIdentityProviderClient({ region: auth.aws_region })
  const pending = new Set<Promise<unknown>>()

  const signIn = (email: string, secret: string) => signInWithPassword(target, email, secret)
  const makeHuman = async (label: string, options: HumanOptions): Promise<Human> => {
    const email = `${smokeConfig.temporaryEmailPrefix}${label}-${randomBytes(4).toString('hex')}@example.com`
    const secret = `Pw-${randomBytes(12).toString('hex')}!aA1`
    const UserPoolId = auth.user_pool_id
    // Recorded before it exists, so a half-made human is cleaned up too. It runs last: rows are deleted first.
    ledger.onCleanup(`temporary human ${email}`, () =>
      cognito
        .send(new AdminDeleteUserCommand({ Username: email, UserPoolId }))
        .catch(ignoreUserNotFound),
    )
    await createAccount(cognito, UserPoolId, email, secret, options.groups ?? [])
    const { accessToken: jwt, idToken } = await signIn(email, secret)
    const userId = readSubject(jwt)
    deleteAccountRowsAtCleanup(ledger, userId)
    if (options.ensureRecords ?? true) {
      await ensureRecord(gql, jwt, email, userId)
    }
    return { email, idToken, jwt, userId }
  }

  return {
    createHuman: (label, options = {}) => {
      const creation = makeHuman(label, options)
      const done = () => pending.delete(creation)
      pending.add(creation)
      creation.then(done, done)
      return creation
    },
    settle: async () => {
      await Promise.allSettled([...pending])
    },
  }
}

/** Delete the temporary humans a killed run left behind, and their rows: prefixed, and older than any live run's. */
export async function sweepStaleHumans(target: Target, ledger: Ledger): Promise<void> {
  const { auth } = target.outputs
  const cognito = new CognitoIdentityProviderClient({ region: auth.aws_region })
  let paginationToken: string | undefined
  let swept = 0
  for (let page = 0; page < SWEEP_MAX_PAGES; page += 1) {
    const listed = await cognito.send(
      new ListUsersCommand({
        Filter: `email ^= "${smokeConfig.temporaryEmailPrefix}"`,
        PaginationToken: paginationToken,
        UserPoolId: auth.user_pool_id,
      }),
    )
    for (const user of listed.Users ?? []) {
      const userId = user.Attributes?.find((attribute) => attribute.Name === 'sub')?.Value
      if (
        user.Username &&
        userId &&
        Date.now() - (user.UserCreateDate?.getTime() ?? Date.now()) > STALE_AFTER_MS
      ) {
        deleteAccountRowsAtCleanup(ledger, userId)
        await cognito.send(
          new AdminDeleteUserCommand({ Username: user.Username, UserPoolId: auth.user_pool_id }),
        )
        swept += 1
      }
    }
    paginationToken = listed.PaginationToken
    if (!paginationToken) {
      break
    }
  }
  if (swept > 0) {
    console.log(`🧹 swept ${swept} temporary humans a previous run left behind`)
  }
}
