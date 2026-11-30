/**
 * DynamoDB table settings the schema builder does not expose.
 *
 * `a.model()` describes fields, indexes and authorization. Table properties such as time to live are set through
 * the L1 escape hatch, which this module wraps.
 *
 */

/** Every self-expiring model names its expiry the same way. */
const EXPIRY_ATTRIBUTE_NAME = 'expiresAt'

/**
 * The one member of Amplify's DynamoDB table wrapper this module sets.
 */
interface TableWithTimeToLive {
  timeToLiveAttribute: { readonly attributeName?: string; readonly enabled: boolean }
}

interface SetupTimeToLiveProps {
  readonly idempotencyKeyTable: TableWithTimeToLive
  readonly notificationTable: TableWithTimeToLive
}

/**
 * Enable time to live on every table that self-expires.
 *
 * WARNING: TTL reads epoch seconds as a Number. An ISO-8601 string is accepted and then silently ignored, so nothing
 * expires. That is why the expiry fields are `a.timestamp()`, not `a.datetime()`.
 *
 * WARNING: TTL is not prompt. AWS deletes within 48 hours of the timestamp, with no upper bound. A reader that needs
 * the row gone by a deadline must also filter on read.
 */
export function setupTimeToLive({
  idempotencyKeyTable,
  notificationTable,
}: SetupTimeToLiveProps): void {
  for (const table of [idempotencyKeyTable, notificationTable]) {
    table.timeToLiveAttribute = { attributeName: EXPIRY_ATTRIBUTE_NAME, enabled: true }
  }
}
