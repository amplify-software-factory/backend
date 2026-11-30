/**
 * Validated environment for the manage-account Lambda. Validated once per cold start.
 *
 * Every value is injected by `config/manage-account-config.ts` and resolved by CloudFormation at deploy.
 */
import { z } from 'zod'
import { parseEnv } from '../shared/parse-env'

const envSchema = z.object({
  /** Deployment environment name, used to tag structured log output. */
  ENVIRONMENT: z.string().min(1),
  /** The `User` model's table. Read and updated; never created here. */
  USER_TABLE_NAME: z.string().min(1),
})

export const env = parseEnv(envSchema, 'manage-account')
