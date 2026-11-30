/**
 * Ensure a list of rows exists, in order, one conditional write each.
 *
 * Every row this function writes goes to a model with `disableOperations`, so no client can reach it and IAM
 * writes it directly. AppSync therefore does not stamp the housekeeping fields on these rows; the code sets them.
 *
 * One function writes every row from a list in the handler. Each record would otherwise need its own conditional
 * `PutCommand` and its own try/catch. A new record is one list entry.
 *
 * ─── The rule the chain follows ───
 *
 * WARNING: **"already exists" is a success and continues the chain; a real failure on a required record stops it.**
 * `CREATED` and `EXISTED` both continue. `EXISTED` is the common case on a returning caller, and it is why the next
 * record still gets checked. A `FAILED` on a required record throws to the caller. A `FAILED` on an optional record
 * is logged, and the chain continues.
 *
 * So a returning account, whose `User` row exists, still has its remaining rows checked. **Ordering is a real
 * dependency:** every row here is keyed on the same `sub` as the `User` row, so a hard failure on that one must not
 * leave orphans behind it.
 *
 * NOTE: **not a `TransactWriteItems`, deliberately.** A transaction would make the set atomic and lose the repair
 * property above: a caller missing one row would fail the whole write because the others already exist. Atomicity
 * is the wrong goal here; convergence is.
 */

import { PutCommand } from '@aws-sdk/lib-dynamodb'
import { isConditionFailure } from '../shared/condition-failure'
import { documentClient } from './document-client'
import { env } from './env'

/** What happened to one record's rows, collapsed across them. */
type EnsureOutcome = 'CREATED' | 'EXISTED' | 'FAILED' | 'NOTHING_TO_DO'

export interface RecordPlan {
  /**
   * The rows to ensure — one conditional write each.
   *
   * Usually one. `AuthIdentity` is the exception and passes one per federated provider subject, which is why
   * this is a list rather than a single item: a native sign-up passes none, and an empty list is
   * `NOTHING_TO_DO` rather than an error.
   */
  readonly items: readonly Record<string, unknown>[]
  /** What the log line and the returned summary call this record. Lower camel case, e.g. `user`. */
  readonly label: string
  /**
   * Whether a failure other than "already exists" reaches the caller.
   *
   * `true` for the `User` row, which the client cannot render without. `false` for `AuthIdentity` rows, which are
   * evidence the caller does not wait on.
   */
  readonly required: boolean
  readonly tableName: string
}

/** One entry per plan, keyed by its label — what the caller logs. */
export type EnsureSummary = Record<string, EnsureOutcome>

/**
 * Walk the plans in order and ensure each one's rows.
 *
 * @returns an outcome per label, for one structured log line rather than one per write.
 * @throws When a `required` plan fails for any reason other than its rows already existing.
 */
export async function ensureRecords(
  plans: readonly RecordPlan[],
  userId: string,
): Promise<EnsureSummary> {
  const summary: EnsureSummary = {}

  for (const plan of plans) {
    const outcome = await ensurePlan(plan, userId)
    summary[plan.label] = outcome

    if (outcome === 'FAILED' && plan.required) {
      // Stop rather than press on: everything after this is keyed on the same `sub`, so continuing would
      // write rows hanging off a record that does not exist.
      throw new Error(`could not create the ${plan.label} record`)
    }
  }

  return summary
}

// FAILED wins over CREATED: a partial result is a failure, and reporting it as a success hides a half-written set.
async function ensurePlan(plan: RecordPlan, userId: string): Promise<EnsureOutcome> {
  if (plan.items.length === 0) {
    return 'NOTHING_TO_DO'
  }

  let created = false
  let failed = false

  for (const item of plan.items) {
    try {
      await documentClient.send(
        new PutCommand({
          ConditionExpression: 'attribute_not_exists(id)',
          Item: item,
          TableName: plan.tableName,
        }),
      )

      created = true
    } catch (error) {
      if (isConditionFailure(error)) {
        continue
      }

      failed = true

      // One line per failed row. The label makes it greppable.
      console.error('ensure-user-record could not write a record', {
        environment: env.ENVIRONMENT,
        error: error instanceof Error ? error.message : 'unknown',
        label: plan.label,
        userId,
      })
    }
  }

  if (failed) {
    return 'FAILED'
  }

  return created ? 'CREATED' : 'EXISTED'
}
