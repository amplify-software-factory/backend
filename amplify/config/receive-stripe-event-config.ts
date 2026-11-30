/**
 * Wiring for the Stripe webhook: its public URL and its one table.
 *
 * ─── Least privilege ───
 *
 * | Table | Granted | Why not more |
 * |---|---|---|
 * | `IdempotencyKey` | `GetItem`, `PutItem` | The duplicate-delivery lock, keyed on the Stripe event id |
 *
 * The function holds no other table. Stripe cannot sign an AWS SigV4 request, so the Function URL uses `NONE` auth,
 * and the Stripe signature check is the only gate.
 *
 */
import type { ITable } from 'aws-cdk-lib/aws-dynamodb'
import { FunctionUrlAuthType, type IFunction } from 'aws-cdk-lib/aws-lambda'
import { asConfigurableFunction } from './as-configurable-function'
import { ENVIRONMENT } from './deploy-env'

interface SetupReceiveStripeEventProps {
  readonly idempotencyKeyTable: ITable
  /** The webhook, as `backend.receiveStripeEvent.resources.lambda`. */
  readonly receiveStripeEventFunction: IFunction
}

/** Give the webhook its public URL and its table. Returns the URL. */
export function setupReceiveStripeEvent({
  idempotencyKeyTable,
  receiveStripeEventFunction,
}: SetupReceiveStripeEventProps): string {
  const configurableFunction = asConfigurableFunction(receiveStripeEventFunction)

  configurableFunction.addEnvironment('ENVIRONMENT', ENVIRONMENT)
  configurableFunction.addEnvironment('IDEMPOTENCY_KEY_TABLE_NAME', idempotencyKeyTable.tableName)

  idempotencyKeyTable.grant(receiveStripeEventFunction, 'dynamodb:GetItem', 'dynamodb:PutItem')

  // TODO(reserved-concurrency): no concurrency ceiling. Restore it once the account quota (L-B99A9384) is above 15:
  // pass `cfnFunction` back in and set `reservedConcurrentExecutions` on it. A ceiling is the rate brake on this
  // unauthenticated endpoint, so restoring it is a security fix. It is off because reserving 5 dropped the unreserved
  // pool below AWS's minimum of 10. `defineFunction` has no option for it (L1).

  const functionUrl = receiveStripeEventFunction.addFunctionUrl({
    authType: FunctionUrlAuthType.NONE,
  })

  return functionUrl.url
}
