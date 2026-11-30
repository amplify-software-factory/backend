/**
 * Audit models: the history of records, written by the server only.
 *
 */

import { a } from '@aws-amplify/backend'
import { STAFF_READERS } from '../staff-audiences'

export const auditModels = {
  /**
   * AuditLog: one entry per event on any record. Attached by a generic `targetRecordId`, so a new model gets
   * a trail with no schema change.
   *
   * WARNING: no client writes. An entry is evidence, and a client must not be able to mint evidence. Lambdas
   * write it via IAM.
   */
  AuditLog: a
    .model({
      id: a.id(),

      // What the entry is about. Strings rather than `a.id()` plus an enum, so a new target type needs no
      // schema change.
      targetRecordId: a.string(),
      // Set only when the target's key has a sort key. No index is built on it.
      targetRecordSortKey: a.string(),
      targetRecordType: a.string(), // e.g. "Organization", "User". Open by construction

      // Who wrote it. Null `authorUserId` for a system entry.
      authorType: a.ref('AuditAuthorType'),
      authorUserId: a.id(),

      // What happened. Open string, so new events need no schema change.
      eventCode: a.string(),
      message: a.string(), // Human-readable account of the event. Never personal data
      previousValue: a.string(),
      newValue: a.string(),

      // Point-in-time snapshot of the target, so a review judges against what the record looked like then.
      targetSnapshot: a.json(),

      // Visibility. PRIVATE by default. PUBLIC also reaches the target record's owner.
      visibility: a.ref('AuditEntryVisibility'),
      // Set to the target's owner only while `visibility` is PUBLIC, cleared otherwise. A null matches nobody,
      // so the owner rule below needs no resolver.
      ownerVisibleUserId: a.id(),

      // A reply is its own entry, pointing back at the one it answers.
      replyToEntryId: a.id(),

      // Cross-references to other records, with a note. An entry still belongs to one target only.
      relatedRecordIds: a.string().array(),
      relationNote: a.string(),

      createdAt: a.datetime(),
    })
    .disableOperations(['create', 'update', 'delete'])
    .authorization((allow) => [
      allow.ownerDefinedIn('ownerVisibleUserId').identityClaim('sub').to(['read']),
      allow.groups(STAFF_READERS).to(['read']),
    ]),
}
