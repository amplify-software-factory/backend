/**
 * Platform models: values that describe the whole platform rather than one account.
 *
 * Two models: `AppUpdatePolicy` (which app builds may keep running) and `PlatformCounter` (platform totals).
 * Nothing here describes a person.
 *
 */
import { a } from '@aws-amplify/backend'

export const platformModels = {
  /**
   * AppUpdatePolicy: whether a build of the app may keep running, and where to get a newer one.
   *
   * The client reads its own row at launch and compares build numbers:
   *
   * | Condition | What the client does |
   * |---|---|
   * | `build < minimumBuildNumber` | Forced update: a blocking screen with the store link |
   * | `build < latestBuildNumber` | Optional nudge, dismissible |
   * | otherwise | nothing |
   *
   * The build numbers are compared. The version string is only displayed, because "1.10.0" sorts below "1.4.0"
   * if compared as text.
   *
   * The key is platform and distribution channel. A channel with no row falls back to the platform's `DEFAULT` row.
   *
   * WARNING: if this read fails, the client lets the user in. The gate blocks known-bad builds. Failing closed
   * would turn one database error into an outage for every user.
   *
   * WARNING: `minimumBuildNumber` must never exceed a build actually available in that channel. Setting it above
   * the store's latest build locks every user out. Admin only, and the write path should reject a minimum above
   * the latest.
   *
   * TODO: until that write path exists, an admin can set the field directly.
   */
  AppUpdatePolicy: a
    .model({
      platform: a.string().required(),
      distributionChannel: a.string().required(),
      minimumBuildNumber: a.integer(),
      latestBuildNumber: a.integer(),
      latestVersion: a.string(), // Display only, e.g. "1.4.0". Never compared
      storeUrl: a.url(),
      createdAt: a.datetime(),
      updatedAt: a.datetime(),
    })
    .identifier(['platform', 'distributionChannel'])
    .authorization((allow) => [
      // The check runs before sign-in, so a guest must be able to read it.
      allow.guest().to(['read']),
      allow.authenticated().to(['read']),
      // Admin only, and no `delete`: deleting the DEFAULT row silently removes the gate for every channel.
      allow.groups(['admin']).to(['create', 'read', 'update']),
    ]),

  /**
   * PlatformCounter: one row per reporting period, changed only by atomic increments from Lambdas.
   *
   * `scope` is `LIFETIME` or `MONTH`, and `period` is `ALL` or `YYYY-MM`.
   */
  PlatformCounter: a
    .model({
      scope: a.string().required(),
      period: a.string().required(),

      // Accounts: install → sign-up → verified → deletion requested → deleted.
      // Counts installs, not devices or people. A reinstall is a new install.
      appInstallCount: a.integer().default(0),
      signUpCount: a.integer().default(0),
      accountDeletionsRequestedByUserCount: a.integer().default(0),
      accountDeletionsRequestedByPlatformCount: a.integer().default(0),
      accountsRecoveredCount: a.integer().default(0),
      accountsDeletedCount: a.integer().default(0),
      accountsVerifiedCount: a.integer().default(0),
      accountsRestrictedCount: a.integer().default(0),
      accountsSuspendedCount: a.integer().default(0),
      accountsBannedCount: a.integer().default(0),

      createdAt: a.datetime(),
      updatedAt: a.datetime(),
    })
    .identifier(['scope', 'period'])
    // WARNING: no client writes. A client that could increment these would falsify the platform's own numbers.
    .disableOperations(['create', 'update', 'delete'])
    .authorization((allow) => [allow.groups(['admin']).to(['read'])]),
}
