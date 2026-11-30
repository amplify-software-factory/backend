/**
 * Wiring for the profile writer: the `User` row, and nothing else.
 *
 * ─── Least privilege ───
 *
 * | Resource | Granted | Why not more |
 * |---|---|---|
 * | `User` | read, `UpdateItem` | Saves to the profile. No `PutItem`: creation belongs to `ensure-user-record` alone |
 *
 * WARNING: `PutItem` on `User` is deliberately absent. If this function could create a `User` row, a save against a
 * missing row would mint one without the defaults `ensure-user-record` sets. The handler's `attribute_exists(id)`
 * condition says the same thing; this grant makes it true whatever the handler does later.
 *
 */

import type { ITable } from 'aws-cdk-lib/aws-dynamodb'
import type { IFunction } from 'aws-cdk-lib/aws-lambda'
import { asConfigurableFunction } from './as-configurable-function'
import { ENVIRONMENT } from './deploy-env'

interface SetupManageAccountProps {
  /** The profile writer, as `backend.manageAccount.resources.lambda`. */
  readonly manageAccountFunction: IFunction
  readonly userTable: ITable
}

/** Give the profile writer its names and its two grants on the `User` table. */
export function setupManageAccount({
  manageAccountFunction,
  userTable,
}: SetupManageAccountProps): void {
  const configurableFunction = asConfigurableFunction(manageAccountFunction)

  configurableFunction.addEnvironment('ENVIRONMENT', ENVIRONMENT)
  configurableFunction.addEnvironment('USER_TABLE_NAME', userTable.tableName)

  userTable.grantReadData(manageAccountFunction)
  userTable.grant(manageAccountFunction, 'dynamodb:UpdateItem')
}
