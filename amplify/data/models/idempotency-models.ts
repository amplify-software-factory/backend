/**
 * Idempotency models: the lock that makes a retried action run once.
 *
 * Shared by any write path that takes a client-generated key. It is one model, not one per action, because the lock
 * is the same for every caller.
 */

import { a } from '@aws-amplify/backend'
import { STAFF_READERS } from '../staff-audiences'

export const idempotencyModels = {
  /**
   * IdempotencyKey: one row per client-generated key, locking a logical action to exactly one outcome across retries.
   *
   * `id` is the client's UUID, generated once per action before any retry. That turns "has this already happened"
   * into a condition on the write (`attribute_not_exists(id)`) rather than a read followed by a write.
   *
   * WARNING: **the backend standard names an `IdempotencyKeyIndex`, and this model deliberately has none.** A GSI earns
   * its place when a caller needs a row without holding its key. Here the caller holds the key by construction, so
   * `GetItem(id)` answers what the index would. On a conflicting retry the Lambda reads this row by the key the retry
   * already has. `targetRecordId` and `targetRecordType` say which record to return instead.
   *
   * The `idempotencyKey` field is not added to the other models. It belongs to whichever model's write-path Lambda is
   * built first, not to three models ahead of any writer.
   */
  IdempotencyKey: a
    .model({
      id: a.id(), // The client's UUID itself, never generated here

      // What this key protected, set by the Lambda in the same TransactWriteItems as the record it locks.
      targetRecordId: a.string(),
      targetRecordType: a.string(), // Kind of the target record. An open string, so a new kind needs no schema change

      createdAt: a.datetime(),
      // WARNING: `a.timestamp()`, never `a.datetime()`. TTL reads epoch seconds as a Number and silently ignores an
      // ISO-8601 string. A day covers any retry window.
      expiresAt: a.timestamp(),
    })
    // Every write is a Lambda's own TransactWriteItems via IAM, bypassing AppSync. A client that could write here could
    // manufacture a lock with no protected record behind it, or probe whether an action already ran.
    .disableOperations(['create', 'update', 'delete'])
    .authorization((allow) => [
      // Staff read only, to debug a stuck action. No owner grant: the row belongs to an action, not a person, and the
      // record it points at carries its own owner rule.
      allow.groups(STAFF_READERS).to(['read']),
    ]),
}
