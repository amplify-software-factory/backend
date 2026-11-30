/**
 * Identity operations: the user record, the profile and preferences, and the consent ledger. Each takes no user id:
 * the subject is the caller's token.
 */
import { a } from '@aws-amplify/backend'
import { invokeLambda } from '../invoke-lambda'

export const identityOperations = {
  /**
   * Create the caller's `User` and `AuthIdentity` rows, or leave the existing ones. The only creator of either.
   * Idempotent: every write is conditional on `attribute_not_exists(id)`. Also activates an invited membership on
   * the first sign-in.
   */
  ensureUserRecord: a
    .mutation()
    .returns(a.ref('EnsureUserRecordResult'))
    .handler(invokeLambda('ensureUserRecord'))
    .authorization((allow) => [allow.authenticated()]),

  /**
   * Edit the caller's profile and preferences. An omitted argument is unchanged. `fullName` cannot be cleared, so
   * `null` leaves it as it is; an empty `jobTitle` or `phoneNumber` clears it. `clearProfileImage: true` clears
   * the profile photo, which has no empty value; sent together with a new photo it is refused with
   * `ARGUMENT_INVALID`. Every given field is written together, or none is.
   */
  updateProfile: a
    .mutation()
    .arguments({
      clearProfileImage: a.boolean(),
      fullName: a.string(),
      jobTitle: a.string(),
      notificationPreferences: a.ref('NotificationPreferences'),
      phoneNumber: a.string(),
      preferredLanguage: a.string(),
      profileImageKey: a.string(),
      profileImageSizeBytes: a.integer(),
      themeMode: a.ref('ThemeMode'),
    })
    .returns(a.ref('UpdateProfileResult'))
    .handler(invokeLambda('manageAccount'))
    .authorization((allow) => [allow.authenticated()]),

  /**
   * Record an acceptance of one version of one legal document. The handler stamps `acceptedAt`, `createdAt` and
   * `ipCountry`.
   *
   * TODO: nothing verifies `version` against `contentHash` yet. The manifest lives in `platform-config`, which the
   * function cannot read.
   */
  recordLegalAcceptance: a
    .mutation()
    .arguments({
      contentHash: a.string().required(),
      documentType: a.ref('LegalDocumentType').required(),
      locale: a.string(),
      version: a.string().required(),
    })
    .returns(a.ref('RecordLegalAcceptanceResult'))
    .handler(invokeLambda('manageLegalAcceptance'))
    .authorization((allow) => [allow.authenticated()]),

  /** Withdraw a consent by appending a row with `withdrawnAt`, never by editing the acceptance. */
  recordLegalWithdrawal: a
    .mutation()
    .arguments({ documentType: a.ref('LegalDocumentType').required() })
    .returns(a.ref('RecordLegalWithdrawalResult'))
    .handler(invokeLambda('manageLegalAcceptance'))
    .authorization((allow) => [allow.authenticated()]),
}
