/**
 * manage-account: the caller's own profile and preferences, validated before they are written. The caller comes
 * from the token and is never an argument.
 */
import type { Context } from 'aws-lambda'
import type { RouteTable } from '../shared/serve-route'
import { serveRoute } from '../shared/serve-route'
import { updateProfile } from './actions/update-profile'

const routes = {
  updateProfile: { callers: ['user'], run: updateProfile },
} satisfies RouteTable

export const handler = (event: unknown, context: Context): Promise<unknown> =>
  serveRoute({ context, event, lambdaName: 'manage-account', routes })
