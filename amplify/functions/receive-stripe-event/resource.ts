import { defineFunction, secret } from '@aws-amplify/backend'

/**
 * receive-stripe-event: Stripe's webhook ingress. The only inbound HTTP entry point in this backend.
 *
 * It verifies the signature, records the event id once, and acknowledges. No business handler is wired yet.
 *
 * `reservedConcurrentExecutions` is set in the config module, because `defineFunction` has no such option. This is
 * the one Lambda an unauthenticated caller can invoke, so a concurrency ceiling is the brake.
 */
export const receiveStripeEvent = defineFunction({
  entry: './handler.ts',
  environment: {
    STRIPE_SECRET_KEY: secret('STRIPE_SECRET_KEY'),
    STRIPE_WEBHOOK_SECRET: secret('STRIPE_WEBHOOK_SECRET'),
  },
  memoryMB: 512,
  name: 'receive-stripe-event',
  resourceGroupName: 'data',
  timeoutSeconds: 15,
})
