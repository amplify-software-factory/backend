/**
 * The one pipeline every AppSync Lambda serves its operations through:
 * read the field (and action) → check the caller type → `resolveActor` → run → log → wrap the result or the error.
 *
 * A handler declares its route table and calls this; routes and actions never catch to reword, never log the
 * served field, and never build an error by hand.
 *
 * ─── Two wire shapes, chosen by the resolver ───
 *
 * `amplify/data/invoke-lambda-resolver.js` sends `envelope: true` and expects `{ data }` or `{ error }` back, which
 * it raises as a GraphQL error with `errorType` + `errorInfo` (the API protocol). A guest field still behind
 * `a.handler.function` cannot carry `errorInfo`, so for it a refusal is thrown as `CODE: message` instead.
 */
import type { Context } from 'aws-lambda'
import { projectConfig } from '../../config/project-config'
import type { ActionOutcome } from '../../data/enum-values'
import {
  type Actor,
  type CallerType,
  canCallerTypeCall,
  readCallerType,
  resolveActor,
} from './actor'
import { type ApiErrorEnvelope, apiError, buildErrorEnvelope, isApiError } from './api-error'
import { readRoute } from './read-route'

/** What an action returns. `serveRoute` adds the `action` echo. */
type ActionResult = { outcome: ActionOutcome } & Record<string, unknown>

/** What a route may read about the request beyond its arguments. */
export interface RouteRequest {
  headers: Readonly<Record<string, string | undefined>>
  identity: unknown
}

interface RouteRules {
  /** Every argument this action takes beyond the ones all actions share. Another action's argument is refused. */
  accepts?: readonly string[]
}

/** An operation or action open to signed-in callers only. */
interface SignedInRoute extends RouteRules {
  callers: readonly ('staff' | 'user')[]
  // Method syntax on purpose: each route narrows `args` to its own shape.
  run(actor: Actor, args: unknown, request: RouteRequest): Promise<unknown>
}

/** An operation or action a guest may call too. `actor` is null for a guest. */
interface PublicRoute extends RouteRules {
  callers: readonly CallerType[]
  public: true
  run(actor: Actor | null, args: unknown, request: RouteRequest): Promise<unknown>
}

type Route = PublicRoute | SignedInRoute

/** A `manage[Subject]` field: one route per value of its `action` argument. */
export interface ManageRoute {
  actions: Readonly<Record<string, Route>>
}

/** A Lambda's operations, keyed by schema field name, sorted A–Z. */
export type RouteTable = Readonly<Record<string, ManageRoute | Route>>

type WireResult = { data: unknown } | { error: ApiErrorEnvelope }

interface Served {
  action: string | null
  fieldName: string
}

function readArguments(event: unknown): Record<string, unknown> {
  const args = (event as { arguments?: unknown }).arguments
  return args && typeof args === 'object' ? (args as Record<string, unknown>) : {}
}

function readHeaders(event: unknown): Record<string, string | undefined> {
  const headers = (event as { request?: { headers?: unknown } }).request?.headers
  if (!headers || typeof headers !== 'object') {
    return {}
  }
  return Object.fromEntries(
    Object.entries(headers as Record<string, unknown>).map(([name, value]) => [
      name.toLowerCase(),
      typeof value === 'string' ? value : undefined,
    ]),
  )
}

function isManageRoute(route: ManageRoute | Route): route is ManageRoute {
  return 'actions' in route
}

function isPublicRoute(route: Route): route is PublicRoute {
  return 'public' in route && route.public
}

function pickAction(
  route: ManageRoute,
  args: Record<string, unknown>,
): { action: string; route: Route } {
  const action = args.action
  const picked =
    typeof action === 'string' && Object.hasOwn(route.actions, action)
      ? route.actions[action]
      : undefined
  if (typeof action !== 'string' || !picked) {
    throw apiError('ACTION_UNKNOWN', { details: { allowedActions: Object.keys(route.actions) } })
  }
  const accepted = new Set(picked.accepts)
  const foreign = Object.values(route.actions)
    .flatMap((sibling) => sibling.accepts ?? [])
    .filter((name, index, names) => names.indexOf(name) === index)
    .filter((name) => !accepted.has(name) && args[name] !== undefined && args[name] !== null)
  if (foreign.length > 0) {
    throw apiError('ACTION_ARGUMENT_NOT_ACCEPTED', {
      fieldErrors: foreign.map((field) => ({ code: 'ACTION_ARGUMENT_NOT_ACCEPTED', field })),
    })
  }
  return { action, route: picked }
}

async function runRoute(
  route: Route,
  args: Record<string, unknown>,
  request: RouteRequest,
): Promise<unknown> {
  const callerType = readCallerType(request.identity)
  if (!canCallerTypeCall(route.callers, callerType)) {
    throw callerType === 'guest'
      ? apiError('AUTHENTICATION_REQUIRED')
      : apiError('CALLER_TYPE_NOT_ALLOWED', { details: { allowedCallers: route.callers } })
  }
  if (callerType === 'guest' && isPublicRoute(route)) {
    return route.run(null, args, request)
  }
  return route.run(resolveActor(request.identity), args, request)
}

// Written to stdout directly: the console prefix would break the embedded metric format.
// Counted by RouteFaults, which config/alarms-config.ts alarms on.
function recordFault(functionName: string): void {
  const metric = {
    _aws: {
      CloudWatchMetrics: [
        {
          Dimensions: [['FunctionName']],
          Metrics: [{ Name: 'RouteFaults', Unit: 'Count' }],
          Namespace: projectConfig.metricNamespace,
        },
      ],
      Timestamp: Date.now(),
    },
    FunctionName: functionName,
    RouteFaults: 1,
  }
  process.stdout.write(`${JSON.stringify(metric)}\n`)
}

function toWireFailure(
  error: unknown,
  served: Served,
  envelope: boolean,
  context: Pick<Context, 'awsRequestId' | 'functionName'>,
): WireResult {
  const requestId = context.awsRequestId
  if (isApiError(error)) {
    console.log('route refused', { ...served, code: error.code, requestId })
    if (!envelope) {
      // A guest field still on `a.handler.function`: the code travels in the message (`CODE: message`).
      throw new Error(error.message)
    }
    return { error: buildErrorEnvelope(error, requestId) }
  }
  console.error('route failed', { ...served, error, requestId })
  if (!envelope) {
    throw error
  }
  recordFault(context.functionName)
  return { error: buildErrorEnvelope(apiError('INTERNAL'), requestId) }
}

/**
 * Serve one AppSync event from a Lambda's route table.
 *
 * @returns `{ data }` or `{ error }` for the JS resolver; the bare result for a guest `a.handler.function` field.
 */
export async function serveRoute({
  context,
  event,
  lambdaName,
  routes,
}: {
  context: Pick<Context, 'awsRequestId' | 'functionName'>
  event: unknown
  lambdaName: string
  routes: RouteTable
}): Promise<unknown> {
  // First: it is what refuses a malformed event, so everything below may read it as an object.
  const { fieldName, route } = readRoute(event, routes, lambdaName)
  const envelope = (event as { envelope?: unknown }).envelope === true
  const request: RouteRequest = {
    headers: readHeaders(event),
    identity: (event as { identity?: unknown }).identity ?? null,
  }
  const args = readArguments(event)
  const served: Served = { action: null, fieldName }
  try {
    if (!isManageRoute(route)) {
      const data = await runRoute(route, args, request)
      console.log('route served', { ...served, lambdaName })
      return envelope ? { data } : data
    }
    const picked = pickAction(route, args)
    served.action = picked.action
    const result = (await runRoute(picked.route, args, request)) as ActionResult
    const data = { ...result, action: picked.action }
    console.log('route served', { ...served, lambdaName, outcome: result.outcome })
    return envelope ? { data } : data
  } catch (error) {
    return toWireFailure(error, served, envelope, context)
  }
}
