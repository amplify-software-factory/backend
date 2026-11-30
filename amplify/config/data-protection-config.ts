/**
 * Deletion protection and point-in-time recovery on `prod`'s stateful resources: the Cognito user pool and every
 * model table.
 *
 * `RETAIN` keeps a resource when its *stack* is deleted; it does nothing about someone deleting the *resource*.
 * Deletion protection is that second guard, and PITR is the way back from a bad write, which neither guard
 * covers. They are set here in code rather than in the console, because a hand-set flag is drift that the next
 * deploy can quietly reset.
 *
 * **Every model table, not a chosen list.** Iterating the tables means a new model is protected the day it is
 * added, instead of the day someone remembers this file. That includes the self-expiring ones
 * (`time-to-live-config.ts`). PITR is billed per GB stored, so on tables that small the cost is noise.
 *
 * `main` and sandboxes get neither. They are disposable by design, and deletion protection would make
 * `ampx sandbox delete` and an app teardown fail partway.
 *
 * WARNING: **tearing down `prod` needs these turned off first**, or its stack stops at `DELETE_FAILED` on the
 * first protected resource.
 */
import type { CfnUserPool } from 'aws-cdk-lib/aws-cognito'
import { IS_PRODUCTION } from './deploy-env'

/**
 * The two members of Amplify's DynamoDB table wrapper this module sets. Amplify's real type is not importable,
 * for the reason `as-configurable-function.ts` gives about its own narrowing.
 */
interface ProtectableTable {
  deletionProtectionEnabled: boolean
  pointInTimeRecoveryEnabled: boolean
}

interface SetupDataProtectionProps {
  /** `backend.data.resources.cfnResources.amplifyDynamoDbTables`: every model table, keyed by model name. */
  readonly amplifyDynamoDbTables: Record<string, ProtectableTable>
  readonly cfnUserPool: CfnUserPool
}

/** Protect `prod`'s user pool and model tables; leave every other environment disposable. */
export function setupDataProtection({
  amplifyDynamoDbTables,
  cfnUserPool,
}: SetupDataProtectionProps): void {
  cfnUserPool.deletionProtection = IS_PRODUCTION ? 'ACTIVE' : 'INACTIVE'

  for (const table of Object.values(amplifyDynamoDbTables)) {
    table.deletionProtectionEnabled = IS_PRODUCTION
    table.pointInTimeRecoveryEnabled = IS_PRODUCTION
  }
}
