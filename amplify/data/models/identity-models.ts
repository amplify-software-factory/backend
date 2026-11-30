/**
 * Identity models: the user, their federated sign-in identities, and the record of legal acceptances.
 *
 * Three models: `User`, `AuthIdentity`, `LegalAcceptance`.
 *
 * WARNING: no client writes to any of them. Each is written by the Lambda that owns it, via IAM.
 */

import { a } from '@aws-amplify/backend'
import { MODERATION_STAFF, STAFF_READERS } from '../staff-audiences'

export const identityModels = {
  /**
   * User: one row per person.
   *
   * `id` is the Cognito user-pool `sub`, so identity resolution is a direct `get`. Cognito holds sign-in identifiers
   * and group membership only. Profile fields live here, never in Cognito custom attributes.
   *
   * WARNING: no client writes. Profile and preference edits go through `updateProfile`, which validates them, so the
   * generated mutations are disabled and the owner reads only.
   *
   * Reads by non-owners (the member list, a teammate's name) go through a Lambda, because a model rule cannot say
   * "members of this organization".
   */
  User: a
    .model({
      id: a.id(), // The Cognito user-pool `sub`. Never generated here
      email: a.string(), // Copied from Cognito at creation. Cognito remains the sign-in truth
      status: a.ref('UserStatus'),
      // The one organization the user belongs to: a membership that is not `REMOVED`. Claimed conditionally, so the
      // one-organization rule holds under concurrent calls.
      organizationId: a.id(),

      // ─── Profile ───
      fullName: a.string(),
      profileImage: a.ref('Asset'),
      jobTitle: a.string(),
      phoneNumber: a.string(),

      // ─── Preferences ───
      preferredLanguage: a.string(), // BCP 47: `en` or `zh-Hans`
      themeMode: a.ref('ThemeMode'),
      notificationPreferences: a.ref('NotificationPreferences'),

      // ─── Server-maintained ───
      cognitoUsername: a
        .string()
        .authorization((allow) => [allow.groups(STAFF_READERS).to(['read'])]),
      unreadNotificationCount: a.integer().default(0), // Kept by the notification counter sync

      createdAt: a.datetime(),
      updatedAt: a.datetime(),
    })
    .disableOperations(['create', 'update', 'delete'])
    .authorization((allow) => [
      allow.ownerDefinedIn('id').identityClaim('sub').to(['read']),
      allow.groups(STAFF_READERS).to(['read']),
    ]),

  /**
   * AuthIdentity: one row per federated sign-in identity (Google or Apple) linked to an account.
   *
   * Native email or phone sign-ins get no row; the user pool already holds them.
   *
   * `id` is deterministic, `${provider}#${providerSubject}`, so the reconciliation lookup is a `get` and a duplicate
   * create fails on the implicit `attribute_not_exists(id)` condition.
   *
   * WARNING: `User.id` (the Cognito `sub`) and `providerSubject` (Google's or Apple's own subject) are different
   * values. Never conflate them.
   *
   * WARNING: never written by `pre-sign-up`, which runs before the `User` row exists. `ensure-user-record` writes it,
   * reading Cognito's `identities` attribute.
   */
  AuthIdentity: a
    .model({
      id: a.id(), // Deterministic: `${provider}#${providerSubject}`
      userId: a.id(), // = User.id = the Cognito pool `sub`
      provider: a.ref('SignInProvider'), // Federated values only
      providerSubject: a.string(), // The provider's own subject id. NOT the Cognito pool `sub`
      createdAt: a.datetime(), // Also when the identity was linked
    })
    // WARNING: no client writes. A client that could create a row could claim another person's Apple or Google
    // subject, and with it their account. Rows are written by `ensure-user-record` via IAM.
    .disableOperations(['create', 'update', 'delete'])
    .authorization((allow) => [
      // The owner sees which external identities sign in to their account. Never another user.
      allow.ownerDefinedIn('userId').identityClaim('sub').to(['read']),
      allow.groups(STAFF_READERS).to(['read']),
    ]),

  /**
   * LegalAcceptance: one row per acceptance or withdrawal of one version of one legal document. Append-only.
   *
   * WARNING: no client writes. A client-written row would let a user claim to have accepted a version they never saw.
   * `manage-legal-acceptance` is the only writer: it stamps `acceptedAt`, `createdAt` and `ipCountry`, and it writes
   * withdrawals as new rows rather than editing an acceptance.
   */
  LegalAcceptance: a
    .model({
      id: a.id(),
      userId: a.id(), // = User.id = the Cognito sub. Drives the GSI and the owner rule.
      documentType: a.ref('LegalDocumentType'),
      version: a.string(), // Points at the dated document in platform-config
      contentHash: a.string(), // SHA-256 of the exact rendered text shown
      locale: a.string(), // The language it was presented in
      ipCountry: a.string(), // Coarse, derived server-side. Never a raw IP
      acceptedAt: a.datetime(),
      withdrawnAt: a.datetime(), // Set on a new withdrawal row, never by editing the acceptance
      createdAt: a.datetime(), // Server-stamped recording time, and the GSI sort key
    })
    .secondaryIndexes((index) => [
      index('userId')
        .sortKeys(['createdAt'])
        .name('UserIdIndex')
        .queryField('listLegalAcceptancesByUserId'),
    ])
    .disableOperations(['create', 'update', 'delete'])
    .authorization((allow) => [
      // Read only. The owner sees what they accepted; moderation staff read for audit and dispute review.
      allow.ownerDefinedIn('userId').identityClaim('sub').to(['read']),
      allow.groups(MODERATION_STAFF).to(['read']),
    ]),
}
