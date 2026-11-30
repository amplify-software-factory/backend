/**
 * Grants a Lambda permission to `Query` a table's secondary indexes.
 *
 * A GSI is a separate IAM resource from its table, and `grantReadData` does not reach it here. On a CDK-owned `Table`,
 * that method knows the indexes it created and grants `table/index/*` alongside the table ARN. Amplify hands its model
 * tables over as imported `ITable`s, built from attributes rather than constructed. CDK knows nothing about their
 * indexes, so the grant stops at the table.
 *
 * WARNING: **nothing local catches the omission.** The grant compiles, synths and deploys, and the function runs until
 * the first request that takes an index path. DynamoDB then refuses with `not authorized to perform: dynamodb:Query on
 * resource: …/index/<Name>`. The failure appears in a CloudWatch log on a real user's request.
 *
 * Five config modules carried the same gap. Four of them had a JSDoc line asserting the opposite: that the coarse grant
 * "covers the index ARNs". It never did.
 *
 * Named for what it grants rather than `setup*`, because it is a helper called from inside a config module rather than
 * a concern `backend.ts` orchestrates. It has the same shape as `./as-configurable-function.ts`.
 */
import type { ITable } from 'aws-cdk-lib/aws-dynamodb'
import { PolicyStatement } from 'aws-cdk-lib/aws-iam'
import type { IFunction } from 'aws-cdk-lib/aws-lambda'

interface GrantIndexQueryProps {
  /** The Lambda, as `backend.<name>.resources.lambda`. */
  readonly fn: IFunction
  /**
   * The tables whose indexes this function queries: **the tables, not the indexes.**
   *
   * Scoped to `index/*` per table rather than to one named index, because naming them here would put the index names in
   * a second place and let the policy drift silently from the store module that queries them. The table boundary is the
   * one that matters: a function reaches the indexes of the tables it was already granted read on, and no others.
   */
  readonly tables: readonly ITable[]
}

/** Let `fn` run `Query` against every secondary index on each of `tables`. */
export function grantIndexQuery({ fn, tables }: GrantIndexQueryProps): void {
  fn.addToRolePolicy(
    new PolicyStatement({
      actions: ['dynamodb:Query'],
      resources: tables.map((table) => `${table.tableArn}/index/*`),
    }),
  )
}
