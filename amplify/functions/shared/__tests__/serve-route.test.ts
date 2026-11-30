/**
 * serveRoute: caller-type gates, action dispatch and argument ownership, and the two wire shapes: the envelope
 * for the JS resolver, `CODE: message` for a guest field still on `a.handler.function`.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { apiError } from '../api-error'
import { API_ERRORS } from '../api-error-catalog'
import { type RouteTable, serveRoute } from '../serve-route'

const USER = { sub: 'user-1' }
const STAFF = { groups: ['admin'], sub: 'staff-1' }
const CONTEXT = { awsRequestId: 'request-1', functionName: 'test-function' }

const run = vi.fn()

const routes = {
  listThings: { callers: ['guest', 'user'], public: true, run },
  manageThing: {
    actions: {
      SET_COLOR: { accepts: ['color'], callers: ['user'], run },
      SET_SIZE: { accepts: ['size'], callers: ['user'], run },
      STAFF_ONLY: { callers: ['staff'], run },
    },
  },
  updateThing: { callers: ['user'], run },
} satisfies RouteTable

function serve(
  fieldName: string,
  args: Record<string, unknown>,
  identity: unknown,
  envelope = true,
) {
  return serveRoute({
    context: CONTEXT,
    event: { arguments: args, envelope, fieldName, identity },
    lambdaName: 'test',
    routes,
  })
}

describe('serveRoute', () => {
  beforeEach(() => {
    run.mockReset()
    run.mockResolvedValue({ outcome: 'APPLIED' })
    vi.spyOn(console, 'log').mockImplementation(() => undefined)
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
  })

  it('runs the action with the actor and echoes the action in the result', async () => {
    const result = await serve('manageThing', { action: 'SET_COLOR', color: 'red' }, USER)
    expect(result).toEqual({ data: { action: 'SET_COLOR', outcome: 'APPLIED' } })
    expect(run).toHaveBeenCalledWith(
      { type: 'user', userId: 'user-1' },
      { action: 'SET_COLOR', color: 'red' },
      { headers: {}, identity: USER },
    )
  })

  it('serves a plain route without an action echo', async () => {
    run.mockResolvedValue({ id: 'thing-1' })
    expect(await serve('updateThing', {}, USER)).toEqual({ data: { id: 'thing-1' } })
  })

  it('refuses an unknown action, naming the allowed ones', async () => {
    const result = await serve('manageThing', { action: 'EXPLODE' }, USER)
    expect(result).toMatchObject({
      error: {
        errorInfo: { details: { allowedActions: ['SET_COLOR', 'SET_SIZE', 'STAFF_ONLY'] } },
        errorType: 'ACTION_UNKNOWN',
      },
    })
    expect(run).not.toHaveBeenCalled()
  })

  it('does not treat an Object.prototype member as an action', async () => {
    const result = await serve('manageThing', { action: 'constructor' }, USER)
    expect(result).toMatchObject({ error: { errorType: 'ACTION_UNKNOWN' } })
  })

  it('refuses an argument that belongs to a sibling action', async () => {
    const result = await serve('manageThing', { action: 'SET_COLOR', color: 'red', size: 3 }, USER)
    expect(result).toMatchObject({
      error: {
        errorInfo: { fieldErrors: [{ code: 'ACTION_ARGUMENT_NOT_ACCEPTED', field: 'size' }] },
        errorType: 'ACTION_ARGUMENT_NOT_ACCEPTED',
      },
    })
    expect(run).not.toHaveBeenCalled()
  })

  it('lets a sibling argument through when it is null', async () => {
    const result = await serve(
      'manageThing',
      { action: 'SET_COLOR', color: 'red', size: null },
      USER,
    )
    expect(result).toMatchObject({ data: { action: 'SET_COLOR' } })
  })

  it('refuses a plain user on a staff action, naming who may call it', async () => {
    const result = await serve('manageThing', { action: 'STAFF_ONLY' }, USER)
    expect(result).toMatchObject({
      error: {
        errorInfo: { category: 'PERMISSION_DENIED', details: { allowedCallers: ['staff'] } },
        errorType: 'CALLER_TYPE_NOT_ALLOWED',
      },
    })
    expect(run).not.toHaveBeenCalled()
  })

  it('admits staff on a staff action and on a user action', async () => {
    expect(await serve('manageThing', { action: 'STAFF_ONLY' }, STAFF)).toMatchObject({
      data: { action: 'STAFF_ONLY' },
    })
    expect(await serve('updateThing', {}, STAFF)).toHaveProperty('data')
    expect(run).toHaveBeenLastCalledWith(
      { type: 'staff', userId: 'staff-1' },
      {},
      { headers: {}, identity: STAFF },
    )
  })

  it('refuses a guest with AUTHENTICATION_REQUIRED on a signed-in route', async () => {
    const result = await serve('manageThing', { action: 'SET_COLOR', color: 'red' }, null)
    expect(result).toMatchObject({
      error: { errorInfo: { category: 'UNAUTHENTICATED' }, errorType: 'AUTHENTICATION_REQUIRED' },
    })
    expect(run).not.toHaveBeenCalled()
  })

  it('serves a guest on a public route with a null actor', async () => {
    run.mockResolvedValue({ items: [] })
    expect(await serve('listThings', {}, null)).toEqual({ data: { items: [] } })
    expect(run).toHaveBeenCalledWith(null, {}, { headers: {}, identity: null })
  })

  it('lower-cases header names for the route', async () => {
    await serveRoute({
      context: CONTEXT,
      event: {
        arguments: {},
        envelope: true,
        fieldName: 'updateThing',
        identity: USER,
        request: { headers: { 'CloudFront-Viewer-Country': 'FR' } },
      },
      lambdaName: 'test',
      routes,
    })
    expect(run).toHaveBeenCalledWith(
      expect.anything(),
      {},
      {
        headers: { 'cloudfront-viewer-country': 'FR' },
        identity: USER,
      },
    )
  })

  it('returns a refusal as the envelope, with the request id and the catalog text', async () => {
    run.mockRejectedValue(apiError('USER_NOT_FOUND', { details: { reason: 'test' } }))
    const result = await serve('manageThing', { action: 'SET_COLOR', color: 'red' }, USER)
    expect(result).toEqual({
      error: {
        errorInfo: {
          category: 'NOT_FOUND',
          details: { reason: 'test' },
          docsUrl: null,
          fieldErrors: null,
          hint: API_ERRORS.USER_NOT_FOUND.hint,
          requestId: 'request-1',
          retryAfterSeconds: null,
          retryable: false,
        },
        errorType: 'USER_NOT_FOUND',
        message: API_ERRORS.USER_NOT_FOUND.message,
      },
    })
    expect(process.stdout.write).not.toHaveBeenCalled()
  })

  it('returns a fault as INTERNAL without its message, and publishes RouteFaults', async () => {
    run.mockRejectedValue(new Error('secret internals'))
    const result = await serve('manageThing', { action: 'SET_COLOR', color: 'red' }, USER)
    expect(JSON.stringify(result)).not.toContain('secret internals')
    expect(process.stdout.write).toHaveBeenCalledWith(expect.stringContaining('"RouteFaults":1'))
    expect(process.stdout.write).toHaveBeenCalledWith(
      expect.stringContaining('"FunctionName":"test-function"'),
    )
    expect(result).toMatchObject({
      error: { errorInfo: { retryable: true }, errorType: 'INTERNAL' },
    })
  })

  it('throws for an unroutable field instead of falling back to another route', async () => {
    await expect(serve('deleteThing', {}, USER)).rejects.toThrow(
      'test has no route for deleteThing',
    )
  })

  it('throws CODE: message for a guest field on a.handler.function, and answers the bare result', async () => {
    await expect(serve('manageThing', { action: 'STAFF_ONLY' }, USER, false)).rejects.toThrow(
      /^CALLER_TYPE_NOT_ALLOWED: /,
    )
    await expect(serve('manageThing', { action: 'SET_COLOR' }, USER, false)).resolves.toEqual({
      action: 'SET_COLOR',
      outcome: 'APPLIED',
    })
  })

  it('rethrows a fault on a field without the envelope, so Lambda counts it as an error', async () => {
    run.mockRejectedValue(new Error('boom'))
    await expect(serve('updateThing', {}, USER, false)).rejects.toThrow('boom')
  })
})
