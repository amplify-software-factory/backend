/**
 * Tests for the Stripe webhook. A verified delivery is recorded and acknowledged, a bad signature or body is refused
 * with 400 and writes nothing, a repeat delivery is acknowledged without a second record, and a failed write is not
 * acknowledged, so Stripe retries it.
 */
import { DynamoDBDocumentClient, PutCommand } from '@aws-sdk/lib-dynamodb'
import { mockClient } from 'aws-sdk-client-mock'
import Stripe from 'stripe'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

const SECRET = 'whsec_test_secret'
const TABLE = 'IdempotencyKey-test-NONE'
const documentMock = mockClient(DynamoDBDocumentClient)
const signer = new Stripe('sk_test_dummy')

type Handler = (event: unknown, context: unknown) => Promise<{ body?: string; statusCode: number }>
let handler: Handler

beforeAll(async () => {
  Object.assign(process.env, {
    ENVIRONMENT: 'test',
    IDEMPOTENCY_KEY_TABLE_NAME: TABLE,
    STRIPE_SECRET_KEY: 'sk_test_dummy',
    STRIPE_WEBHOOK_SECRET: SECRET,
  })
  handler = (await import('../handler')).handler as unknown as Handler
})

beforeEach(() => {
  documentMock.reset()
  documentMock.on(PutCommand).resolves({})
  vi.spyOn(console, 'log').mockImplementation(() => undefined)
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
})

/** A delivery as Stripe sends it: the raw JSON body and a signature computed with the webhook secret. */
function delivery(id = 'evt_1', secret = SECRET) {
  const body = JSON.stringify({ id, object: 'event', type: 'invoice.paid' })
  const signature = signer.webhooks.generateTestHeaderString({ payload: body, secret })
  return { body, headers: { 'stripe-signature': signature }, isBase64Encoded: false }
}

describe('receive-stripe-event handler', () => {
  it('records a verified delivery once and acknowledges it', async () => {
    const response = await handler(delivery('evt_1'), {})

    expect(response.statusCode).toBe(200)
    const calls = documentMock.commandCalls(PutCommand)
    expect(calls).toHaveLength(1)
    expect(calls[0]?.args[0].input.Item?.id).toBe('evt_1')
  })

  it('acknowledges a repeat delivery without a second record', async () => {
    documentMock
      .on(PutCommand)
      .rejects(Object.assign(new Error('conditional'), { name: 'ConditionalCheckFailedException' }))

    const response = await handler(delivery('evt_1'), {})

    expect(response.statusCode).toBe(200)
  })

  it('refuses a signature made with another secret, and writes nothing', async () => {
    const response = await handler(delivery('evt_1', 'whsec_someone_else'), {})

    expect(response).toEqual({ body: 'signature verification failed', statusCode: 400 })
    expect(documentMock.commandCalls(PutCommand)).toHaveLength(0)
  })

  it('refuses a request with no stripe-signature header', async () => {
    const { body } = delivery()
    const response = await handler({ body, headers: {}, isBase64Encoded: false }, {})

    expect(response).toEqual({ body: 'missing stripe-signature header', statusCode: 400 })
  })

  it('refuses a request with no body', async () => {
    const response = await handler({ headers: {}, isBase64Encoded: false }, {})

    expect(response).toEqual({ body: 'invalid request body', statusCode: 400 })
  })

  it('does not acknowledge a delivery whose record cannot be written, so Stripe retries it', async () => {
    documentMock.on(PutCommand).rejects(new Error('ProvisionedThroughputExceededException'))

    await expect(handler(delivery('evt_1'), {})).rejects.toThrow(
      'ProvisionedThroughputExceededException',
    )
  })
})
