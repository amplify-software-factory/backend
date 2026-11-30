import { describe, expect, it } from 'vitest'
import { decodeRawBody } from '../decode-raw-body'

describe('decodeRawBody', () => {
  it('refuses a request with no body at all', () => {
    expect(decodeRawBody({ body: undefined, isBase64Encoded: false })).toEqual({
      error: 'request had no body',
      success: false,
    })
  })

  it('passes a non-base64 body through unchanged', () => {
    const body = '{"id":"evt_1","type":"payment_intent.succeeded"}'

    expect(decodeRawBody({ body, isBase64Encoded: false })).toEqual({
      payload: body,
      success: true,
    })
  })

  it('decodes a base64-encoded body to the exact bytes Stripe signed', () => {
    const original = '{"id":"evt_1","type":"payment_intent.succeeded"}'
    const encoded = Buffer.from(original, 'utf8').toString('base64')

    expect(decodeRawBody({ body: encoded, isBase64Encoded: true })).toEqual({
      payload: original,
      success: true,
    })
  })
})
