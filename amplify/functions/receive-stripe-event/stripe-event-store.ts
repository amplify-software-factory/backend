/**
 * Every table read and write the webhook makes. The only file here that imports the AWS SDK.
 *
 * The idempotency lock is the Stripe event id. Stripe retries a delivery for up to three days on any non-2xx
 * response, so a duplicate delivery is expected. A conditional put on `IdempotencyKey` makes the second one a no-op.
 *
 * No business handler is wired yet. When one is, it writes in the same transaction as this lock.
 *
 */

import { DynamoDBClient } from '@aws-sdk/client-dynamodb'
import { DynamoDBDocumentClient, PutCommand } from '@aws-sdk/lib-dynamodb'
import Stripe from 'stripe'
import { isConditionFailure } from '../shared/condition-failure'
import { env } from './env'

/** Stripe retries for three days and allows manual re-delivery beyond that. Thirty days covers both. */
const STRIPE_EVENT_IDEMPOTENCY_TTL_SECONDS = 30 * 24 * 60 * 60

const documentClient = DynamoDBDocumentClient.from(new DynamoDBClient({}))
const stripe = new Stripe(env.STRIPE_SECRET_KEY)

/**
 * Verify the signature and parse the event. A local HMAC comparison, with no network call.
 *
 * @throws {Stripe.errors.StripeSignatureVerificationError} When the signature does not match, is too old, or the
 *   header is malformed.
 */
export function constructStripeEvent(payload: string, signatureHeader: string): Stripe.Event {
  return stripe.webhooks.constructEvent(payload, signatureHeader, env.STRIPE_WEBHOOK_SECRET)
}

/**
 * Record that this Stripe event id has been received. Returns `DUPLICATE` when the id is already recorded.
 */
export async function recordStripeEvent(
  eventId: string,
  eventType: string,
): Promise<'DUPLICATE' | 'RECORDED'> {
  const now = new Date()

  try {
    await documentClient.send(
      new PutCommand({
        ConditionExpression: 'attribute_not_exists(id)',
        Item: {
          createdAt: now.toISOString(),
          expiresAt: Math.floor(now.getTime() / 1000) + STRIPE_EVENT_IDEMPOTENCY_TTL_SECONDS,
          id: eventId,
          targetRecordId: eventId,
          targetRecordType: `STRIPE_EVENT:${eventType}`,
        },
        TableName: env.IDEMPOTENCY_KEY_TABLE_NAME,
      }),
    )
    return 'RECORDED'
  } catch (error) {
    if (isConditionFailure(error)) {
      return 'DUPLICATE'
    }
    throw error
  }
}
