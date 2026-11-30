/**
 * Validated environment for the receive-stripe-event Lambda. Validated once per cold start.
 *
 * A misconfigured webhook fails silently from Stripe's side: Stripe sees a non-2xx and retries for three days.
 */
import { z } from 'zod'
import { parseEnv } from '../shared/parse-env'

const envSchema = z.object({
  /** Deployment environment name, used to tag structured log output. */
  ENVIRONMENT: z.string().min(1),
  /** The duplicate-delivery guard. Stripe retries. The event id is the lock. */
  IDEMPOTENCY_KEY_TABLE_NAME: z.string().min(1),
  /** Passed to the Stripe client. Checked for shape at cold start. */
  STRIPE_SECRET_KEY: z.string().startsWith('sk_'),
  /** Verifies that a request came from Stripe. Checked for shape at cold start, not only presence. */
  STRIPE_WEBHOOK_SECRET: z.string().startsWith('whsec_'),
})

export const env = parseEnv(envSchema, 'receive-stripe-event')
