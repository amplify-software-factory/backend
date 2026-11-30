import { randomBytes } from 'node:crypto'
import {
  AdminDeleteUserCommand,
  CognitoIdentityProviderClient,
} from '@aws-sdk/client-cognito-identity-provider'
import { CognitoUserAttribute, CognitoUserPool } from 'amazon-cognito-identity-js'
import type { Human } from '../kit/actors.mts'
import { check, checkError, dataOf } from '../kit/checks.mts'
import type { Gql } from '../kit/client.mts'
import type { Ledger } from '../kit/ledger.mts'
import { defineSuite } from '../kit/suite.mts'
import type { Target } from '../kit/target.mts'
import { smokeConfig } from '../smoke.config.mts'

interface EnsureUserRecordResult {
  organizationId: string | null
  userCreated: boolean
  userId: string
}

const ENSURE = 'mutation { ensureUserRecord { organizationId userCreated userId } }'

const UPDATE_PROFILE = `mutation (
  $fullName: String
  $notificationPreferences: NotificationPreferencesInput
  $preferredLanguage: String
  $themeMode: ThemeMode
) {
  updateProfile(
    fullName: $fullName
    notificationPreferences: $notificationPreferences
    preferredLanguage: $preferredLanguage
    themeMode: $themeMode
  ) {
    fullName
    notificationPreferences { deliveryChannel weeklyDigestEnabled }
    outcome
    preferredLanguage
    themeMode
  }
}`

const PHOTO = `mutation ($clearProfileImage: Boolean, $profileImageKey: String) {
  updateProfile(clearProfileImage: $clearProfileImage, profileImageKey: $profileImageKey) {
    outcome
    profileImageKey
  }
}`

const PROFILE = {
  fullName: 'Smoke Tester',
  notificationPreferences: { deliveryChannel: 'IN_APP_ONLY', weeklyDigestEnabled: false },
  preferredLanguage: 'zh-Hans',
  themeMode: 'DARK',
}

async function checkSignUp(gql: Gql, human: Human): Promise<void> {
  const first = dataOf(
    'ensureUserRecord, first call',
    await gql<{ ensureUserRecord: EnsureUserRecordResult }>(human.jwt, ENSURE),
  )
  check(
    'ensureUserRecord creates the User row on the first call, with no organization',
    first?.ensureUserRecord.userCreated === true &&
      first.ensureUserRecord.userId === human.userId &&
      first.ensureUserRecord.organizationId === null,
    first,
  )
  const second = dataOf(
    'ensureUserRecord, second call',
    await gql<{ ensureUserRecord: EnsureUserRecordResult }>(human.jwt, ENSURE),
  )
  check(
    'ensureUserRecord is idempotent: userCreated is false on the second call',
    second?.ensureUserRecord.userCreated === false,
    second,
  )
}

async function saveProfile(gql: Gql, human: Human): Promise<void> {
  const updated = dataOf(
    'updateProfile',
    await gql<{ updateProfile: Record<string, unknown> }>(human.jwt, UPDATE_PROFILE, PROFILE),
  )
  check(
    'updateProfile writes the profile and the preferences, and echoes them',
    updated?.updateProfile.outcome === 'APPLIED' &&
      updated.updateProfile.preferredLanguage === 'zh-Hans' &&
      updated.updateProfile.themeMode === 'DARK',
    updated,
  )
  const repeated = dataOf(
    'updateProfile, repeated',
    await gql<{ updateProfile: { outcome: string } }>(human.jwt, UPDATE_PROFILE, PROFILE),
  )
  check(
    'updateProfile with the same values is UNCHANGED',
    repeated?.updateProfile.outcome === 'UNCHANGED',
    repeated,
  )
}

async function checkProfilePhoto(gql: Gql, human: Human): Promise<void> {
  const withPhoto = dataOf(
    'updateProfile, photo set',
    await gql<{ updateProfile: { profileImageKey: string | null } }>(human.jwt, PHOTO, {
      profileImageKey: `profiles/smoke-${human.userId}/avatar.webp`,
    }),
  )
  const withoutPhoto = dataOf(
    'updateProfile, photo removed',
    await gql<{ updateProfile: { outcome: string; profileImageKey: string | null } }>(
      human.jwt,
      PHOTO,
      { clearProfileImage: true },
    ),
  )
  check(
    'updateProfile clearProfileImage removes the photo',
    withPhoto?.updateProfile.profileImageKey !== null &&
      withoutPhoto?.updateProfile.outcome === 'APPLIED' &&
      withoutPhoto.updateProfile.profileImageKey === null,
    { withoutPhoto, withPhoto },
  )
  checkError(
    'updateProfile clearProfileImage together with a new photo key',
    await gql(human.jwt, PHOTO, {
      clearProfileImage: true,
      profileImageKey: `profiles/smoke-${human.userId}/avatar.webp`,
    }),
    'ARGUMENT_INVALID',
    'INVALID_ARGUMENT',
  )
}

async function checkProfileRefusals(gql: Gql, human: Human): Promise<void> {
  checkError(
    'updateProfile with a language outside the launch languages',
    await gql(human.jwt, UPDATE_PROFILE, { preferredLanguage: 'de' }),
    'ARGUMENT_INVALID',
    'INVALID_ARGUMENT',
  )
  checkError(
    'updateProfile with a blank full name',
    await gql(human.jwt, UPDATE_PROFILE, { fullName: '   ' }),
    'ARGUMENT_REQUIRED',
    'INVALID_ARGUMENT',
  )
}

async function checkOwnRow(gql: Gql, human: Human): Promise<void> {
  const stored = dataOf(
    'getUser, own row',
    await gql<{ getUser: Record<string, unknown> | null }>(
      human.jwt,
      'query ($id: ID!) { getUser(id: $id) { email id organizationId preferredLanguage status } }',
      { id: human.userId },
    ),
  )
  check(
    'the owner reads their own row: ACTIVE, the sign-in email, the saved language, no organization',
    stored?.getUser?.status === 'ACTIVE' &&
      stored.getUser.email === human.email &&
      stored.getUser.preferredLanguage === 'zh-Hans' &&
      stored.getUser.organizationId === null,
    stored,
  )
  const generatedUpdate = await gql(
    human.jwt,
    'mutation ($id: ID!) { updateUser(input: { id: $id, themeMode: LIGHT }) { id } }',
    {
      id: human.userId,
    },
  )
  check(
    'the generated updateUser mutation does not exist',
    (generatedUpdate.errors?.length ?? 0) > 0 && !generatedUpdate.data,
    generatedUpdate,
  )
}

async function checkLegalConsent(gql: Gql, human: Human): Promise<void> {
  const accepted = dataOf(
    'recordLegalAcceptance',
    await gql<{ recordLegalAcceptance: Record<string, unknown> }>(
      human.jwt,
      `mutation {
          recordLegalAcceptance(contentHash: "sha256:smoke", documentType: TERMS_OF_USE, version: "smoke") {
            documentType legalAcceptanceId version
          }
        }`,
    ),
  )
  check(
    'recordLegalAcceptance returns the row it appended',
    accepted?.recordLegalAcceptance.documentType === 'TERMS_OF_USE' &&
      typeof accepted.recordLegalAcceptance.legalAcceptanceId === 'string' &&
      accepted.recordLegalAcceptance.version === 'smoke',
    accepted,
  )
  const withdrawn = dataOf(
    'recordLegalWithdrawal',
    await gql<{ recordLegalWithdrawal: Record<string, unknown> }>(
      human.jwt,
      'mutation { recordLegalWithdrawal(documentType: TERMS_OF_USE) { documentType legalAcceptanceId version } }',
    ),
  )
  check(
    'recordLegalWithdrawal copies the version it withdraws',
    withdrawn?.recordLegalWithdrawal.version === 'smoke' &&
      withdrawn.recordLegalWithdrawal.legalAcceptanceId !==
        accepted?.recordLegalAcceptance.legalAcceptanceId,
    withdrawn,
  )
  checkError(
    'recordLegalWithdrawal of an already withdrawn consent',
    await gql(
      human.jwt,
      'mutation { recordLegalWithdrawal(documentType: TERMS_OF_USE) { version } }',
    ),
    'LEGAL_ACCEPTANCE_ALREADY_WITHDRAWN',
    'CONFLICT',
  )
}

/** Sign up through the web app client, as the app does: the email is the username, with the given attributes. */
function signUp(
  target: Target,
  email: string,
  attributes: CognitoUserAttribute[],
): Promise<{ code?: string; confirmed?: boolean; deliveredTo?: string }> {
  const pool = new CognitoUserPool({
    ClientId: target.outputs.auth.user_pool_client_id,
    UserPoolId: target.outputs.auth.user_pool_id,
  })
  const secret = `Pw-${randomBytes(12).toString('hex')}!aA1`
  return new Promise((resolve) => {
    pool.signUp(email, secret, attributes, [], (error, result) => {
      if (error || !result) {
        resolve({ code: (error as { code?: string } | undefined)?.code ?? 'UNKNOWN' })
        return
      }
      resolve({
        confirmed: result.userConfirmed,
        deliveredTo: result.codeDeliveryDetails?.AttributeName,
      })
    })
  })
}

function temporaryEmail(label: string): string {
  return `${smokeConfig.temporaryEmailPrefix}${label}-${randomBytes(4).toString('hex')}@example.com`
}

/** A sign-up is a Cognito user with no rows; cleanup deletes the user, and the sweep finds it by prefix. */
async function checkSelfSignUp(target: Target, ledger: Ledger): Promise<void> {
  const email = temporaryEmail('signup')
  const cognito = new CognitoIdentityProviderClient({ region: target.outputs.auth.aws_region })
  const UserPoolId = target.outputs.auth.user_pool_id
  ledger.onCleanup(`sign-up ${email}`, () =>
    cognito
      .send(new AdminDeleteUserCommand({ Username: email, UserPoolId }))
      .catch((error: { name?: string }) => {
        if (error.name !== 'UserNotFoundException') {
          throw error
        }
      }),
  )
  const first = await signUp(target, email, [])
  check(
    'a sign-up with the email as the username and no attributes is UNCONFIRMED, with the code sent to email',
    first.code === undefined && first.confirmed === false && first.deliveredTo === 'email',
    first,
  )
  const again = await signUp(target, email, [])
  check(
    'a second sign-up with the same email is UsernameExistsException',
    again.code === 'UsernameExistsException',
    again,
  )
  const attributed = await signUp(target, temporaryEmail('signup-attr'), [
    new CognitoUserAttribute({ Name: 'email', Value: temporaryEmail('signup-value') }),
  ])
  check(
    'a sign-up that sends an email attribute is refused with NotAuthorizedException',
    attributed.code === 'NotAuthorizedException',
    attributed,
  )
}

export const suite = defineSuite({
  name: 'account',
  run: async ({ createHuman, gql, ledger, target }) => {
    await checkSelfSignUp(target, ledger)
    const human = await createHuman('account', { ensureRecords: false })
    await checkSignUp(gql, human)
    await saveProfile(gql, human)
    await checkProfilePhoto(gql, human)
    await checkProfileRefusals(gql, human)
    await checkOwnRow(gql, human)
    await checkLegalConsent(gql, human)
  },
})
