/**
 * See `./resource.ts` for why this is a stream rather than an increment on each producer, and
 * `./resolve-counter-move.ts` for the three deltas and why REMOVE is one of them.
 *
 * ─── Failures return rather than throw ───
 *
 * The first bad record returns as a `batchItemFailure`, which depends on `reportBatchItemFailures` on the event
 * source mapping. Nobody is waiting on this function, so unlike the interactive mutations in this repo it logs and
 * reports rather than surfacing an error to a caller.
 *
 * ─── A drifted counter fails the record instead of forcing itself ───
 *
 * The decrement is refused when the counter is already at zero. That is a real disagreement between the badge
 * and the rows behind it, so the record is reported as failed, retried, and eventually lands in the dead-letter queue where the alarm can find it.
 * **What must never happen is a negative badge**, which is why the guard exists at all rather than an
 * unconditional `ADD`.
 *
 * Env vars: `ENVIRONMENT`, `USER_TABLE_NAME` — see `./env.ts`.
 */

import { DynamoDBClient } from '@aws-sdk/client-dynamodb'
import { DynamoDBDocumentClient, UpdateCommand } from '@aws-sdk/lib-dynamodb'
import type { DynamoDBBatchResponse, DynamoDBStreamHandler } from 'aws-lambda'
import { toBatchItemFailures } from '../shared/to-batch-item-failures'
import { env } from './env'
import { resolveCounterMove } from './resolve-counter-move'

const documentClient = DynamoDBDocumentClient.from(new DynamoDBClient({}))

// if_not_exists, not a bare ADD: Amplify applies the zero default in its resolver, so an older row has no attribute.
// A bare ADD would start from zero, and a decrement would leave a negative badge.
async function moveUnreadCounter(userId: string, delta: -1 | 1): Promise<void> {
  const decrementing = delta < 0

  // WARNING: only the values the expression references may be sent — DynamoDB rejects the whole request for
  // an unused one, so `:zero` is present exactly when the floor guard that reads it is.
  const values: Record<string, number | string> = {
    ':delta': delta,
    ':now': new Date().toISOString(),
    ':zeroBase': decrementing ? 1 : 0,
  }

  if (decrementing) {
    values[':zero'] = 0
  }

  await documentClient.send(
    new UpdateCommand({
      ConditionExpression: decrementing
        ? 'attribute_exists(id) AND (attribute_not_exists(#count) OR #count > :zero)'
        : 'attribute_exists(id)',
      ExpressionAttributeNames: {
        '#count': 'unreadNotificationCount',
        '#updatedAt': 'updatedAt',
      },
      ExpressionAttributeValues: values,
      Key: { id: userId },
      TableName: env.USER_TABLE_NAME,
      UpdateExpression: 'SET #count = if_not_exists(#count, :zeroBase) + :delta, #updatedAt = :now',
    }),
  )
}

export const handler: DynamoDBStreamHandler = async (event) => {
  const batchItemFailures: DynamoDBBatchResponse['batchItemFailures'] = []
  let applied = 0
  let ignored = 0

  for (const record of event.Records) {
    const { delta, recipientUserId } = resolveCounterMove({
      eventName: record.eventName,
      newImage: record.dynamodb?.NewImage,
      oldImage: record.dynamodb?.OldImage,
    })

    if (delta === 0) {
      ignored += 1
      continue
    }

    if (!recipientUserId) {
      // A notification with no recipient cannot be counted against anybody. Retrying will not conjure one,
      // so it is logged and dropped rather than failed — a poison record here would stall the badge for
      // every other user in the batch's shard.
      console.error('notification record carried no recipient', {
        environment: env.ENVIRONMENT,
        eventId: record.eventID,
        eventName: record.eventName,
      })
      ignored += 1
      continue
    }

    try {
      await moveUnreadCounter(recipientUserId, delta)
      applied += 1
    } catch (error) {
      console.error('could not move the unread notification counter', {
        delta,
        environment: env.ENVIRONMENT,
        error,
        eventId: record.eventID,
        recipientUserId,
      })
      batchItemFailures.push(...toBatchItemFailures(record))
      // Lambda redelivers every record from this one on; applying a later one now would count it twice.
      break
    }
  }

  console.log('notification counter synced', {
    applied,
    environment: env.ENVIRONMENT,
    failed: batchItemFailures.length,
    ignored,
  })

  return { batchItemFailures }
}
