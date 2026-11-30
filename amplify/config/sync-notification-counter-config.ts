/**
 * Wiring for the unread-notification counter — one table verb, one stream, one dead-letter queue.
 *
 * ─── Least privilege ───
 *
 * | Table | Granted | Why not more |
 * |---|---|---|
 * | `Notification` | stream read only | Subscribed to, never read as a table and never written |
 *
 *
 * This function needs **all three** event kinds: `INSERT` to count a new notification, `MODIFY` to catch the `readAt`
 * transition, and `REMOVE` because the TTL deletes rows, and an unread row deleted without a `REMOVE` event would
 * strand the count.
 *
 * A filter on the *fields* that matter is not available either: stream filters match the record, and "did
 * `readAt` change" is a comparison between two images rather than a value to match. So the handler decides,
 * and `./resolve-counter-move.ts` returns a zero delta for every write that is not a read-state change.
 *
 * ─── The mapping and the queue go in the function's stack, never the table's ───
 *
 * WARNING: **`notificationTable.stack` is not the data stack, and using it is a circular dependency.** Amplify
 * gives every model its own nested stack inside the data stack, so the model's stack is a child of the one
 * `resourceGroupName: 'data'` puts this function in — and creating the mapping there makes the child take the
 * function as a parameter while the function's role policy already reads the table and stream ARNs out of that
 * `syncNotificationCounterFunction.stack` is used here for the same reason, so the two cannot drift.
 *
 */

import { Duration, RemovalPolicy } from 'aws-cdk-lib'
import type { ITable } from 'aws-cdk-lib/aws-dynamodb'
import { EventSourceMapping, type IFunction, StartingPosition } from 'aws-cdk-lib/aws-lambda'
import { SqsDlq } from 'aws-cdk-lib/aws-lambda-event-sources'
import { Queue } from 'aws-cdk-lib/aws-sqs'
import { asConfigurableFunction } from './as-configurable-function'
import { ENVIRONMENT, IS_PRODUCTION } from './deploy-env'

interface SetupSyncNotificationCounterProps {
  /** Subscribed to, never written. Its stream is what keeps the badge honest. */
  readonly notificationTable: ITable
  /** The consumer, as `backend.syncNotificationCounter.resources.lambda`. */
  readonly syncNotificationCounterFunction: IFunction
  /** The counter's home. Update only. */
  readonly userTable: ITable
}

/** Long enough that a dropped record survives a weekend before anyone has to have noticed. */
const DEAD_LETTER_RETENTION_DAYS = 14

// Bounded, so a permanently failing record cannot hold retry capacity for a day.
// Dropping one lands in the queue below and raises an alarm.
const STREAM_RETRY_ATTEMPTS = 5

/**
 * Give the consumer its table name, one write verb, and the `Notification` stream. Returns the dead-letter
 * queue so `backend.ts` can alarm on it.
 *
 * WARNING: **the stream must be readable before the mapping is created.** `applyBefore` is what says so to
 * CloudFormation; without it the mapping can be created first, fail its own permission check, and roll the
 * deploy back with an error that names neither cause.
 */
export function setupSyncNotificationCounter({
  notificationTable,
  syncNotificationCounterFunction,
  userTable,
}: SetupSyncNotificationCounterProps): Queue {
  const configurableFunction = asConfigurableFunction(syncNotificationCounterFunction)

  // The data stack, because `resourceGroupName: 'data'` put the function there. Deliberately not
  // `notificationTable.stack` — see the WARNING above.
  const functionStack = syncNotificationCounterFunction.stack

  configurableFunction.addEnvironment('ENVIRONMENT', ENVIRONMENT)
  configurableFunction.addEnvironment('USER_TABLE_NAME', userTable.tableName)

  userTable.grant(syncNotificationCounterFunction, 'dynamodb:UpdateItem')

  const deadLetterQueue = new Queue(functionStack, 'SyncNotificationCounterDeadLetterQueue', {
    // RETAIN in prod: these messages are the record of a badge that drifted, and a stack update taking them
    removalPolicy: IS_PRODUCTION ? RemovalPolicy.RETAIN : RemovalPolicy.DESTROY,
    retentionPeriod: Duration.days(DEAD_LETTER_RETENTION_DAYS),
  })

  const streamGrant = notificationTable.grantStreamRead(syncNotificationCounterFunction)

  const mapping = new EventSourceMapping(
    functionStack,
    'SyncNotificationCounterNotificationStreamMapping',
    {
      eventSourceArn: notificationTable.tableStreamArn,
      // No `filters` — all three event kinds matter. See the JSDoc.
      onFailure: new SqsDlq(deadLetterQueue),
      // Lets the handler fail one record without the rest of its batch being redelivered.
      reportBatchItemFailures: true,
      retryAttempts: STREAM_RETRY_ATTEMPTS,
      startingPosition: StartingPosition.LATEST,
      target: syncNotificationCounterFunction,
    },
  )

  streamGrant.applyBefore(mapping)

  return deadLetterQueue
}
