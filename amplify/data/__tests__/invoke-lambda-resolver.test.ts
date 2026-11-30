/**
 * The APPSYNC_JS resolver every operation shares, run against sample contexts. `util.error` is replaced by a
 * function that throws its arguments, because the real one ends the resolver and is not callable outside AppSync.
 *
 * This proves the resolver's logic. Whether AppSync's restricted runtime accepts its syntax is a different
 * question, answered by `aws appsync evaluate-code`.
 */
import { describe, expect, it, vi } from 'vitest'
import { request, response } from '../invoke-lambda-resolver.js'

vi.mock('@aws-appsync/utils', () => ({
  util: {
    error: (message: string, errorType: string, data: unknown, errorInfo: unknown) => {
      throw Object.assign(new Error(message), { data, errorInfo, errorType })
    },
  },
}))

const context = {
  arguments: { action: 'FOLLOW', targetUserId: 'user-2' },
  identity: { sub: 'user-1' },
  info: { fieldName: 'manageRelationship', parentTypeName: 'Mutation' },
  request: { headers: { 'cloudfront-viewer-country': 'FR' } },
  source: null,
}

function responseFor(overrides: Record<string, unknown>) {
  return response({ ...context, ...overrides } as never)
}

describe('request', () => {
  it('invokes the data source with the field, arguments, identity and headers', () => {
    expect(request(context as never)).toEqual({
      operation: 'Invoke',
      payload: {
        arguments: context.arguments,
        envelope: true,
        fieldName: 'manageRelationship',
        identity: context.identity,
        request: { headers: context.request.headers },
        source: null,
        typeName: 'Mutation',
      },
    })
  })

  it('sends headers only from the request, never its body or other keys', () => {
    const payload = request({
      ...context,
      request: { body: 'x', headers: { a: 'b' } },
    } as never).payload
    expect(payload.request).toEqual({ headers: { a: 'b' } })
  })
})

describe('response', () => {
  it('returns the data of a success', () => {
    expect(responseFor({ result: { data: { outcome: 'APPLIED' } } })).toEqual({
      outcome: 'APPLIED',
    })
  })

  it('raises an error envelope as a GraphQL error with errorType and errorInfo', () => {
    const errorInfo = { category: 'NOT_FOUND', requestId: 'request-1' }
    expect.assertions(3)
    try {
      responseFor({
        result: {
          error: {
            errorInfo,
            errorType: 'USER_NOT_FOUND',
            message: 'We could not find that account.',
          },
        },
      })
    } catch (error) {
      expect((error as Error).message).toBe('We could not find that account.')
      expect((error as { errorType: string }).errorType).toBe('USER_NOT_FOUND')
      expect((error as { errorInfo: unknown }).errorInfo).toBe(errorInfo)
    }
  })

  it('answers UNAVAILABLE, retryable, when no Lambda answered', () => {
    expect.assertions(3)
    try {
      responseFor({
        error: { message: 'Lambda:Unhandled', type: 'Lambda:Unhandled' },
        result: null,
      })
    } catch (error) {
      const thrown = error as {
        errorInfo: { category: string; retryable: boolean }
        errorType: string
      }
      expect(thrown.errorType).toBe('UNAVAILABLE')
      expect(thrown.errorInfo.category).toBe('UNAVAILABLE')
      expect(thrown.errorInfo.retryable).toBe(true)
    }
  })

  it('never echoes the Lambda failure text to the caller', () => {
    expect.assertions(1)
    try {
      responseFor({
        error: { message: 'secret internals', type: 'Lambda:Unhandled' },
        result: null,
      })
    } catch (error) {
      expect(JSON.stringify(error, Object.getOwnPropertyNames(error))).not.toContain(
        'secret internals',
      )
    }
  })
})
