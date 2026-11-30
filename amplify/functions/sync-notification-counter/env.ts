/**
 * Validated environment for the sync-notification-counter Lambda. Validated once per cold start.
 *
 * Injected by `config/sync-notification-counter-config.ts` and resolved by CloudFormation at deploy.
 */
import { z } from 'zod'
import { parseEnv } from '../shared/parse-env'

const envSchema = z.object({
  /** Deployment environment name, used to tag structured log output. */
  ENVIRONMENT: z.string().min(1),
  /** The `User` table. `UpdateItem` only — this function never reads or creates a row. */
  USER_TABLE_NAME: z.string().min(1),
})

export const env = parseEnv(envSchema, 'sync-notification-counter')
