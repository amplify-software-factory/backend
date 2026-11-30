/**
 * Creates the signed-in user's records when they are missing, and leaves the ones that exist alone. It has an actor
 * (the token's `sub`) but no account yet.
 */
import type { Context } from 'aws-lambda'
import type { RouteTable } from '../shared/serve-route'
import { serveRoute } from '../shared/serve-route'
import { ensureUserRecord } from './actions/ensure-user-record'

const routes = {
  ensureUserRecord: { callers: ['user'], run: ensureUserRecord },
} satisfies RouteTable

export const handler = (event: unknown, context: Context): Promise<unknown> =>
  serveRoute({ context, event, lambdaName: 'ensure-user-record', routes })
