import { defineFunction } from '@aws-amplify/backend'

/**
 * The consent ledger writer. `recordLegalAcceptance` stamps `acceptedAt`, `createdAt` and `ipCountry` on the server.
 * `recordLegalWithdrawal` appends a row carrying `withdrawnAt`, and copies the version from the row it withdraws.
 *
 * WARNING: the ledger is written only here. A client that could write the row could claim to have accepted a version it
 * never saw, and the record would answer "did this user agree to this version?" with a lie.
 *
 * The function cannot read the document text in `platform-config`, so it cannot check that `version` matches
 * `contentHash`. The hash is recorded, so an audit can recompute it against the canonical text and catch a mismatch.
 */
export const manageLegalAcceptance = defineFunction({
  entry: './handler.ts',
  memoryMB: 512,
  name: 'manage-legal-acceptance',
  resourceGroupName: 'data',
  timeoutSeconds: 15,
})
