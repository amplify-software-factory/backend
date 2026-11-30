import { describe, expect, it } from 'vitest'
import {
  ApiError,
  apiError,
  argumentError,
  argumentRequired,
  buildErrorEnvelope,
  isApiError,
} from '../api-error'
import { API_ERRORS } from '../api-error-catalog'

describe('apiError', () => {
  it('carries the code and writes CODE: message, so a guest field still surfaces the code', () => {
    const error = apiError('USER_NOT_FOUND')
    expect(error).toBeInstanceOf(ApiError)
    expect(error.code).toBe('USER_NOT_FOUND')
    expect(error.message).toBe(`USER_NOT_FOUND: ${API_ERRORS.USER_NOT_FOUND.message}`)
  })

  it('tells a catalogued refusal from a fault', () => {
    expect(isApiError(apiError('INTERNAL'))).toBe(true)
    expect(isApiError(new Error('boom'))).toBe(false)
    expect(isApiError(null)).toBe(false)
  })
})

describe('argumentError', () => {
  it('names the argument at fault', () => {
    expect(argumentError('ARGUMENT_INVALID', 'targetUserId').options.fieldErrors).toEqual([
      { code: 'ARGUMENT_INVALID', field: 'targetUserId' },
    ])
  })

  it('argumentRequired is ARGUMENT_REQUIRED for one field', () => {
    const error = argumentRequired('targetUserId')
    expect(error.code).toBe('ARGUMENT_REQUIRED')
    expect(error.options.fieldErrors).toEqual([
      { code: 'ARGUMENT_REQUIRED', field: 'targetUserId' },
    ])
  })
})

describe('buildErrorEnvelope', () => {
  it('builds the wire shape from the catalog, with the request id', () => {
    const envelope = buildErrorEnvelope(
      apiError('UNAVAILABLE', { details: { limit: 100 }, retryAfterSeconds: 60 }),
      'request-1',
    )
    expect(envelope).toEqual({
      errorInfo: {
        category: 'UNAVAILABLE',
        details: { limit: 100 },
        docsUrl: null,
        fieldErrors: null,
        hint: API_ERRORS.UNAVAILABLE.hint,
        requestId: 'request-1',
        retryAfterSeconds: 60,
        retryable: true,
      },
      errorType: 'UNAVAILABLE',
      message: API_ERRORS.UNAVAILABLE.message,
    })
  })

  it('gives each field error its code text and defaults the optional parts to null', () => {
    const { errorInfo } = buildErrorEnvelope(argumentRequired('targetUserId'), null)
    expect(errorInfo.fieldErrors).toEqual([
      {
        code: 'ARGUMENT_REQUIRED',
        field: 'targetUserId',
        message: API_ERRORS.ARGUMENT_REQUIRED.message,
      },
    ])
    expect(errorInfo.details).toBeNull()
    expect(errorInfo.requestId).toBeNull()
    expect(errorInfo.retryAfterSeconds).toBeNull()
  })
})
