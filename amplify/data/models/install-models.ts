/**
 * Install models: one row per app install, which exists before the person has an account.
 *
 * `AppInstall` is the schema's only pre-account model. Its authorization is staff read and nothing else, because
 * there is no owner to name.
 */

import { a } from '@aws-amplify/backend'
import { STAFF_READERS } from '../staff-audiences'

export const installModels = {
  /**
   * AppInstall: one row per distinct install, created before there is a `sub` to own it.
   *
   * WARNING: **this counts installs, not devices or people.** A reinstall mints a new `installId`, so the same phone
   * appears twice. Any number quoted from this model must say so.
   *
   * A deleted account's install rows keep `userId` set. That is the record that an install once became an account.
   */
  AppInstall: a
    .model({
      // Client-composed `${deviceId}#${installId}`, written with a conditional PutItem — the dedup check
      // is the write, not a query before it.
      id: a.id(),

      // ─── Device info, captured once at creation and never refreshed ───
      language: a.string(), // "en" — distinct from `User.preferredLanguage`
      locale: a.string(), // "en-GB"
      // WARNING: **'IOS' | 'ANDROID', uppercase.** This held lowercase while `DevicePlatform` and
      // `AppUpdatePolicy.platform` held uppercase, so the install-to-push-token correlation this field
      // exists for needed a case fold that nothing performed. A string rather than the enum because a
      // third value (web) should cost nothing here — see `../enums.ts`.
      platform: a.string(),
      appVersion: a.string(),

      // null IS the guest flag: the honest guest count is a query for null rows here, which is what
      // `PlatformCounter.appInstallCount − signUpCount` only approximates.
      userId: a.id(),

      createdAt: a.datetime(),
    })
    // Written by the install-time call via IAM or a guest-scoped Lambda mutation, never by a client —
    // a client that could set `userId` could attribute somebody else's install to its own account.
    // Not built yet.
    .authorization((allow) => [allow.groups(STAFF_READERS).to(['read'])]),
}
