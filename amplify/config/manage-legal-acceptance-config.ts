/**
 * Wiring for the consent ledger's only writer — one table, two verbs, and the name it needs.
 *
 * ─── Least privilege ───
 *
 * | Table | Granted | Why not more |
 * |---|---|---|
 *
 * Read uses `grantReadData` plus **`grantIndexQuery`**, because `recordLegalWithdrawal` finds the row it
 * withdraws through `UserIdIndex`.
 *
 * WARNING: **this line used to claim the coarse grant "covers the index ARNs". It does not.** `grantReadData`
 * reaches `table/index/*` only on a table CDK built, and Amplify hands its model tables over as **imported**
 *
 * WARNING: **this is the only function anywhere that may write this table, and the separation is the control
 * rather than tidiness.** `manage-account` holds read on the same table to gate location sharing on
 * taking `create` off the client closed, reappearing one hop in. Adding `PutItem` there reopens it.
 *
 */

import type { ITable } from 'aws-cdk-lib/aws-dynamodb'
import type { IFunction } from 'aws-cdk-lib/aws-lambda'
import { asConfigurableFunction } from './as-configurable-function'
import { ENVIRONMENT } from './deploy-env'
import { grantIndexQuery } from './grant-index-query'

interface SetupManageLegalAcceptanceProps {
  readonly legalAcceptanceTable: ITable
  /** The consent writer, as `backend.manageLegalAcceptance.resources.lambda`. */
  readonly manageLegalAcceptanceFunction: IFunction
}

/** Give the consent writer its table name, read on the index, and append — never update or delete. */
export function setupManageLegalAcceptance({
  legalAcceptanceTable,
  manageLegalAcceptanceFunction,
}: SetupManageLegalAcceptanceProps): void {
  const configurableFunction = asConfigurableFunction(manageLegalAcceptanceFunction)

  configurableFunction.addEnvironment('ENVIRONMENT', ENVIRONMENT)
  configurableFunction.addEnvironment('LEGAL_ACCEPTANCE_TABLE_NAME', legalAcceptanceTable.tableName)

  legalAcceptanceTable.grantReadData(manageLegalAcceptanceFunction)
  // `UserIdIndex`, which the withdrawal reads. **Not covered by the grant above** — see the WARNING.
  grantIndexQuery({ fn: manageLegalAcceptanceFunction, tables: [legalAcceptanceTable] })
  legalAcceptanceTable.grant(manageLegalAcceptanceFunction, 'dynamodb:PutItem')
}
