/**
 * Tests for the idempotency lock. The Stripe event id is the lock: the first delivery records it, a repeat is a
 * DUPLICATE and not an error, and any other write failure must reach the caller so Stripe retries the delivery.
 */
import { DynamoDBDocumentClient, PutCommand } from '@aws-sdk/lib-dynamodb'
import { mockClient } from 'aws-sdk-client-mock'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

const documentMock = mockClient(DynamoDBDocumentClient)
const TABLE = 'IdempotencyKey-test-NONE'

let recordStripeEvent: typeof import('../stripe-event-store').recordStripeEvent

beforeAll(async () => {
  Object.assign(process.env, {
    ENVIRONMENT: 'test',
    IDEMPOTENCY_KEY_TABLE_NAME: TABLE,
    STRIPE_SECRET_KEY: 'sk_test_dummy',
    STRIPE_WEBHOOK_SECRET: 'whsec_test_dummy',
  })
  recordStripeEvent = (await import('../stripe-event-store')).recordStripeEvent
})

beforeEach(() => {
  documentMock.reset()
  vi.spyOn(console, 'log').mockImplementation(() => undefined)
})

function conditionFailure(): Error {
  return Object.assign(new Error('The conditional request failed'), {
    name: 'ConditionalCheckFailedException',
  })
}

describe('recordStripeEvent', () => {
  it('records a new event id once, with the type, a 30-day expiry and the conditional guard', async () => {
    documentMock.on(PutCommand).resolves({})
    const before = Math.floor(Date.now() / 1000)

    await expect(recordStripeEvent('evt_1', 'invoice.paid')).resolves.toBe('RECORDED')

    const calls = documentMock.commandCalls(PutCommand)
    expect(calls).toHaveLength(1)
    const input = calls[0]?.args[0].input
    expect(input?.TableName).toBe(TABLE)
    expect(input?.ConditionExpression).toBe('attribute_not_exists(id)')
    expect(input?.Item?.id).toBe('evt_1')
    expect(input?.Item?.targetRecordType).toBe('STRIPE_EVENT:invoice.paid')
    const thirtyDays = 30 * 24 * 60 * 60
    expect(input?.Item?.expiresAt).toBeGreaterThanOrEqual(before + thirtyDays)
    expect(input?.Item?.expiresAt).toBeLessThanOrEqual(before + thirtyDays + 5)
  })

  it('returns DUPLICATE for an event id already recorded, not an error', async () => {
    documentMock.on(PutCommand).rejects(conditionFailure())
    await expect(recordStripeEvent('evt_1', 'invoice.paid')).resolves.toBe('DUPLICATE')
  })

  it('rethrows any other write failure, so the delivery is not acknowledged', async () => {
    documentMock.on(PutCommand).rejects(new Error('ProvisionedThroughputExceededException'))
    await expect(recordStripeEvent('evt_1', 'invoice.paid')).rejects.toThrow(
      'ProvisionedThroughputExceededException',
    )
  })
})
