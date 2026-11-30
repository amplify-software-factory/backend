/**
 * WARNING: **a different Lambda from `manage-account` on purpose.** That Lambda reads this table to gate location
 * sharing; one function holding both could write the row it then acts on.
 */
import type { Context } from 'aws-lambda'
import type { RouteTable } from '../shared/serve-route'
import { serveRoute } from '../shared/serve-route'
import { recordLegalAcceptance } from './actions/record-legal-acceptance'
import { recordLegalWithdrawal } from './actions/record-legal-withdrawal'

const routes = {
  recordLegalAcceptance: { callers: ['user'], run: recordLegalAcceptance },
  recordLegalWithdrawal: { callers: ['user'], run: recordLegalWithdrawal },
} satisfies RouteTable

export const handler = (event: unknown, context: Context): Promise<unknown> =>
  serveRoute({ context, event, lambdaName: 'manage-legal-acceptance', routes })
