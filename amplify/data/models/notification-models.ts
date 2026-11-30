/**
 * Notification models: one record shape for every kind of message the platform sends.
 *
 * Adding a kind is adding a registry entry, never a column and never a migration. So `code` is a string rather
 * than an enum, `title` and `body` are rendered by the server, and `payload` is typed per code rather than per column.
 *
 * Nothing here records a push receipt or delivery state. That lives in the sending Lambda. `DeviceToken` sits
 * beside these models because a push address belongs to a device, not a person.
 */

import { a } from '@aws-amplify/backend'
import { STAFF_READERS } from '../staff-audiences'

export const notificationModels = {
  /**
   * Notification: one record, one recipient, one fact worth telling them about.
   *
   * WARNING: **do not turn `code` into `a.ref('NotificationCode')`.** A new code would then need a deploy and a
   * coordinated client release. `category` is the closed, ops-bound vocabulary, and it is the enum.
   *
   * `title` and `body` are rendered by the backend in the recipient's language at send time, and `route` is where a
   * tap goes. `payload` is `a.json()` because its shape is a function of `code`, which this schema cannot declare.
   *
   * `id` is `${recipientUserId}#${dedupeKey}`. A producer's retry is a conditional put on the same id. A new
   * occurrence of the same code puts an occurrence marker in `dedupeKey` (`#reminder1`, `#reminder2`), because each
   * occurrence is a new fact and only a retry of the same occurrence should collide.
   *
   * The merge of notifications that share a `groupKey` is the sending Lambda's decision and is not built. The
   * field exists for it to key off.
   *
   * WARNING: **there is no `delete`.** No client mutation removes a row. The TTL is the only thing that does.
   *
   * WARNING: **`create` is granted to nobody.** The producing Lambda writes every field but `readAt` and
   * `unreadRecipientUserId` via IAM. A notification a client could create would be evidence nobody can rely on.
   *
   * TODO: the `Announcement` writer is missing. Publishing one and fanning out the `Notification` rows that point at
   * it is a Lambda-backed mutation, not built in this pass. The durable home exists; the code that fills it does not.
   *
   * WARNING: **`expiresAt` is `a.timestamp()`, never `a.datetime()`.** DynamoDB TTL reads epoch seconds as a Number
   * and ignores an ISO-8601 string, so a `datetime` would compile, look correct and expire nothing. Deletion is not
   * prompt (AWS purges within roughly 48 hours). Nothing reads "is it gone yet" as a correctness question, so no
   * read-time filter is needed.
   *
   * @index RecipientUserIdIndex: `recipientUserId` + `createdAt`. The recipient's notification list, sorted by
   * `createdAt`.
   */
  Notification: a
    .model({
      // Deterministic: `${recipientUserId}#${dedupeKey}`. A producer's retry is a no-op on the write.
      id: a.id(),

      recipientUserId: a.id(),

      // A registry key, not an enum. See the JSDoc's WARNING before changing this.
      code: a.string(),
      category: a.ref('NotificationCategory'), // The only field that preferences and quiet hours read
      payload: a.json(), // Structured facts, never display text. Its shape is a function of `code`

      // Server-rendered in the recipient's language at send time, never composed by a client
      title: a.string(),
      body: a.string(),
      route: a.string(), // Where tapping this row goes. Unknown code: the notification list itself

      groupKey: a.string(), // What this coalesces with, within this `code` only. The merge is not built
      // Half of `id`, kept as its own field so a producer can check whether it already sent this exact fact
      // without rebuilding `id` from parts.
      dedupeKey: a.string(),

      // WARNING: these two field-level rules **replace** the model-level rule for their fields.
      readAt: a
        .datetime()
        .authorization((allow) => [
          allow.ownerDefinedIn('recipientUserId').identityClaim('sub').to(['read', 'update']),
          allow.groups(STAFF_READERS).to(['read']),
        ]),
      // Set to `recipientUserId` while unread, cleared to null the moment `readAt` is set. It holds the row out of a
      // sparse projection. Nothing reads it for its own sake.
      unreadRecipientUserId: a
        .id()
        .authorization((allow) => [
          allow.ownerDefinedIn('recipientUserId').identityClaim('sub').to(['read', 'update']),
          allow.groups(STAFF_READERS).to(['read']),
        ]),

      // ─── Lifecycle ───
      createdAt: a.datetime(),
      // WARNING. Enabled by the L1 override in `../../config/time-to-live-config.ts`, wired in `../../backend.ts`.
      expiresAt: a.timestamp(),
    })
    .secondaryIndexes((index) => [
      index('recipientUserId')
        .sortKeys(['createdAt'])
        .name('RecipientUserIdIndex')
        .queryField('listNotificationsByRecipientUserId'),
    ])
    // Applies to every field without its own override.
    //
    // TODO: **no `disableOperations` here, unlike `DeviceToken` and `Announcement` below.** This model relies on the
    // absent `create` grant alone rather than on a removed mutation. That is sufficient today and one grant away from
    // not being. Adding `['create','delete']` changes the generated API, so it is left for a decision. `update` must
    // survive either way, because `readAt` and `unreadRecipientUserId` are owner-writable.
    .authorization((allow) => [
      allow.ownerDefinedIn('recipientUserId').identityClaim('sub').to(['read']),
      allow.groups(STAFF_READERS).to(['read']),
    ]),

  /**
   * DeviceToken: one row per device a push may reach, never per person.
   *
   * A phone and a tablet both need push. A reinstall issues a fresh token without invalidating the old one. A token
   * the OS rotates must be prunable without touching the device that still works, so one `pushToken` column on `User`
   * cannot hold this.
   *
   * WARNING: **do not fold this into `AppInstall`.** An install is a fact about how someone uses the app. A token is a
   * push address with a different write pattern and owner.
   *
   * `platform` is a closed enum. `pushProvider` is a string because a new provider needs a code before its store
   * exists, and an enum would put every new provider behind a deploy.
   *
   * `id` is the token itself, so a device registering again is an upsert, not a duplicate row. **A stale token is
   * marked, never deleted.** The mark stops every later send retrying a dead token, without erasing which device a
   * person carried.
   *
   * WARNING: **the write path, once built, must overwrite the row for the same device.** It must not add one per app
   * launch, because both OSes reissue a token under the same device identity far more often than a device changes hands.
   *
   * TODO: **not built in this pass.** The registration write path, and the staleness sweep that sets `stale` after a
   * provider rejects a send. Registration must go through a Lambda. A raw client `create` would let any signed-in
   * user register a token against somebody else's `userId`.
   *
   * WARNING: **`UserIdIndex` (`userId` + `createdAt`) is absent.** This is the removal most likely to need reversing.
   * It is the read the sending Lambda makes before every push. A token missing from a lagging index is a device that
   * silently receives nothing.
   *
   * Retention: no TTL. A token does not expire on a clock. It goes stale only when a provider rejects it. A periodic
   * sweep of stale tokens past a grace period is not built in this pass.
   */
  DeviceToken: a
    .model({
      id: a.id(), // The token itself. A device re-registering is an upsert, not a new row

      userId: a.id(),
      // Closed. See the JSDoc for why this is the enum and `pushProvider` below is not.
      platform: a.ref('DevicePlatform'),
      pushProvider: a.string(),
      appInstallId: a.id(),

      stale: a.boolean().default(false), // A provider rejected the last send to this token
      staleAt: a.datetime(), // When it was marked, for the sweep's grace period

      createdAt: a.datetime(),
      updatedAt: a.datetime(), // Bumped on every reissue upsert, so "still in use" is readable
    })
    // WARNING: no client `create`, `update` or `delete`. A raw client write is a spoofing path. The registration
    // Lambda and the sweep write via IAM.
    .disableOperations(['create', 'update', 'delete'])
    .authorization((allow) => [allow.groups(STAFF_READERS).to(['read'])]),

  /**
   * Announcement: the durable copy of a platform message.
   *
   * A notification row expires after 30 days. A user who clears a notification may open the message again later. So
   * `Notification.payload` carries `announcementId`, and a client resolves this row on tap, and again later, whether or
   * not the notification has expired. `title` and `body` here are the durable source.
   *
   * Notification text is localized platform-wide. This model does not decide that mechanism alone. If per-locale text
   * is designed, it is designed once for all of `Notification`.
   *
   * Publishing is a staff action with reach: every recipient of every future `platform.announcement` reads what this
   * row says. `.disableOperations()` removes the generated mutations, so publishing will be a Lambda-backed custom
   * mutation. **Not built in this pass.**
   *
   * NOTE: **no index, and the absence is the decision.** An index on `publishedAt` needs a partition key with one value,
   * which is a scan dressed as a GSI. A user reaches one row at a time by `id` from `Notification.payload.announcementId`.
   * No list of every announcement is built.
   *
   * Retention: forever. This model exists to outlive the 30-day window of the notifications that point at it. Taking an
   * announcement down is a decision made elsewhere, never a row removal.
   */
  Announcement: a
    .model({
      id: a.id(),
      title: a.string(),
      body: a.string(),
      // Where tapping through goes, mirroring `Notification.route`. Null when the announcement is text only
      route: a.string(),
      publishedAt: a.datetime(),

      createdAt: a.datetime(),
    })
    // No client create, update or delete. See the JSDoc.
    .disableOperations(['create', 'update', 'delete'])
    .authorization((allow) => [
      // Public read: platform-wide messaging, never a private fact. Any recipient of the pointing notification must be
      // able to resolve it, including a Guest who taps a shared link before signing in.
      allow.guest().to(['read']),
      allow.authenticated().to(['read']),
      allow.groups(STAFF_READERS).to(['read']),
    ]),
}
