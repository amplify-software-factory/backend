/**
 * The part of every Lambda test harness that does not depend on the Lambda: env set before the handler is
 * imported (its Zod env runs at import time), console and metric output silenced, and calls built with
 * `routeEvent`.
 *
 * Each Lambda's own `[subject]-harness.ts` adds its mocks and defaults through `setup`, and its own names.
 */
import { afterEach, beforeAll, beforeEach, vi } from 'vitest'
import { ROUTE_CONTEXT, refusalOf, routeEvent, unwrapEnvelope } from './route-event'

const USER_IDENTITY = { sub: 'user-1' }
export const STAFF_IDENTITY = { groups: ['moderator'], sub: 'staff-1' }

interface HarnessOptions {
  env: Record<string, string>
  importHandler: () => Promise<{ handler: (event: never, context: never) => Promise<unknown> }>
  /** Runs before each test, after the console is silenced: reset mocks and set the defaults here. */
  setup?: () => void
}

export interface CallOptions {
  /** `false` for a guest field still on `a.handler.function`. */
  envelope?: boolean
  headers?: Record<string, string>
  identity?: unknown
}

export function useLambdaHarness({ env, importHandler, setup }: HarnessOptions) {
  let handler: Awaited<ReturnType<HarnessOptions['importHandler']>>['handler']

  beforeAll(async () => {
    Object.assign(process.env, env)
    handler = (await importHandler()).handler
  })

  beforeEach(() => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined)
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    setup?.()
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  function answer(fieldName: string, args: Record<string, unknown>, options: CallOptions = {}) {
    const identity = 'identity' in options ? options.identity : USER_IDENTITY
    const event = routeEvent(fieldName, args, {
      envelope: options.envelope,
      headers: options.headers,
      identity,
    })
    return handler(event as never, ROUTE_CONTEXT as never)
  }

  return {
    answer,
    /** The data of a successful call (a guest field's bare result); a refusal throws. */
    call: (fieldName: string, args: Record<string, unknown> = {}, options: CallOptions = {}) =>
      options.envelope === false
        ? answer(fieldName, args, options)
        : unwrapEnvelope(answer(fieldName, args, options)),
    /** The `{ category, code }` of a refused call. */
    refusal: (fieldName: string, args: Record<string, unknown> = {}, options: CallOptions = {}) =>
      refusalOf(answer(fieldName, args, options)),
  }
}
