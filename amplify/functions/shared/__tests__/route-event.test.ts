import { describe, expect, it, vi } from 'vitest'
import { request } from '../../../data/invoke-lambda-resolver.js'
import { apiError } from '../api-error'
import { refusalOf, routeEvent } from './route-event'

// The resolver's `request` never touches `util`; only `response` raises errors through it.
vi.mock('@aws-appsync/utils', () => ({ util: {} }))

describe('routeEvent', () => {
  it('carries what invoke-lambda-resolver.js sends, minus the keys no route reads', () => {
    const ctx = {
      arguments: { targetUserId: 'user-2' },
      identity: { sub: 'user-1' },
      info: { fieldName: 'manageRelationship', parentTypeName: 'Mutation' },
      request: { headers: { 'cloudfront-viewer-country': 'FR' } },
      source: null,
    }
    // The resolver reads only these keys of AppSync's `Context`; the rest of its type is irrelevant here.
    const { source: _source, typeName: _typeName, ...wire } = request(ctx as never).payload
    expect(
      routeEvent(
        'manageRelationship',
        { targetUserId: 'user-2' },
        { headers: { 'cloudfront-viewer-country': 'FR' }, identity: { sub: 'user-1' } },
      ),
    ).toEqual(wire)
  })

  it('drops envelope for a guest field on a.handler.function', () => {
    expect(routeEvent('toggleLike', {}, { envelope: false })).not.toHaveProperty('envelope')
  })
})

describe('refusalOf', () => {
  it('reads the code and category from an envelope', async () => {
    const answered = {
      error: { errorInfo: { category: 'NOT_FOUND' }, errorType: 'USER_NOT_FOUND' },
    }
    expect(await refusalOf(Promise.resolve(answered))).toEqual({
      category: 'NOT_FOUND',
      code: 'USER_NOT_FOUND',
    })
  })

  it("reads the code from a guest field's CODE: message", async () => {
    expect(await refusalOf(Promise.reject(apiError('USER_NOT_FOUND')))).toEqual({
      category: null,
      code: 'USER_NOT_FOUND',
    })
  })

  it('fails loudly when the handler answered data', async () => {
    await expect(refusalOf(Promise.resolve({ data: { outcome: 'APPLIED' } }))).rejects.toThrow(
      /^expected a refusal/,
    )
  })

  it('rethrows a fault that carries no code', async () => {
    await expect(refusalOf(Promise.reject(new Error('boom')))).rejects.toThrow('boom')
  })
})
