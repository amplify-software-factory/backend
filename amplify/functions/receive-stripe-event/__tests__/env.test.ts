/**
 * Tests for the receive-stripe-event environment. The two Stripe secrets are checked for their prefix as well as their
 * presence: a key of the wrong kind must stop the function at cold start, not fail every webhook.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { describeEnvModule } from '../../shared/__tests__/env-module-harness'

const VALID = {
  ENVIRONMENT: 'main',
  IDEMPOTENCY_KEY_TABLE_NAME: 'IdempotencyKey-x',
  STRIPE_SECRET_KEY: 'sk_test_123',
  STRIPE_WEBHOOK_SECRET: 'whsec_123',
}

describe('receive-stripe-event environment', () =>
  describeEnvModule({
    lambda: 'receive-stripe-event',
    load: () => import('../env'),
    valid: VALID,
  }))

describe('receive-stripe-event environment shape', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
    vi.resetModules()
  })

  it.each([
    ['STRIPE_SECRET_KEY', 'whsec_123'],
    ['STRIPE_WEBHOOK_SECRET', 'sk_test_123'],
  ])('refuses %s set to a value of the other kind', async (name, wrongKind) => {
    for (const [key, value] of Object.entries(VALID)) {
      vi.stubEnv(key, key === name ? wrongKind : value)
    }
    vi.spyOn(console, 'error').mockImplementation(() => {})
    await expect(import('../env')).rejects.toThrow('Invalid receive-stripe-event environment')
  })
})
