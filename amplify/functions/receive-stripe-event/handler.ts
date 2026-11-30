import type { LambdaFunctionURLHandler } from 'aws-lambda'
import type Stripe from 'stripe'
import { decodeRawBody } from './decode-raw-body'
import { env } from './env'
import { constructStripeEvent, recordStripeEvent } from './stripe-event-store'

/**
 * Stripe's webhook. Verifies the signature, records the event id once, and acknowledges. No business handler is
 * wired yet, so a verified event is acknowledged and nothing else happens.
 */
export const handler: LambdaFunctionURLHandler = async (event) => {
  const decoded = decodeRawBody({ body: event.body, isBase64Encoded: event.isBase64Encoded })

  if (!decoded.success || decoded.payload === undefined) {
    return { body: 'invalid request body', statusCode: 400 }
  }

  const signatureHeader = event.headers['stripe-signature']

  if (typeof signatureHeader !== 'string' || signatureHeader.length === 0) {
    return { body: 'missing stripe-signature header', statusCode: 400 }
  }

  let stripeEvent: Stripe.Event

  try {
    stripeEvent = constructStripeEvent(decoded.payload, signatureHeader)
  } catch (error) {
    // No detail in the response. The reason goes to the log only.
    console.error('Stripe signature verification failed', {
      environment: env.ENVIRONMENT,
      message: error instanceof Error ? error.message : 'unknown error',
    })
    return { body: 'signature verification failed', statusCode: 400 }
  }

  const outcome = await recordStripeEvent(stripeEvent.id, stripeEvent.type)

  console.log('Stripe event received', {
    environment: env.ENVIRONMENT,
    eventId: stripeEvent.id,
    outcome,
    type: stripeEvent.type,
  })

  return { statusCode: 200 }
}
