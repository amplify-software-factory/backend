/**
 * Validated environment for the ensure-user-record Lambda. Validated once per cold start.
 *
 * Every value is injected by `config/ensure-user-record-config.ts` and resolved by CloudFormation at deploy.
 *
 * `COGNITO_USER_POOL_ID` is read for one call, `AdminGetUser`: the access token on the AppSync event has no email.
 * A data→auth reference like `manage-organization`'s, so it adds no auth→data edge.
 */
import { z } from 'zod'
import { parseEnv } from '../shared/parse-env'

const envSchema = z.object({
  /** The `AuditLog` table. The invite acceptance writes its entry in the same transaction as the activation. */
  AUDIT_LOG_TABLE_NAME: z.string().min(1),
  AUTH_IDENTITY_TABLE_NAME: z.string().min(1),
  COGNITO_USER_POOL_ID: z.string().min(1),
  /** Deployment environment name, used to tag structured log output. */
  ENVIRONMENT: z.string().min(1),
  /** Read by key, and updated once to move an invitation to `ACTIVE`. */
  ORGANIZATION_MEMBERSHIP_TABLE_NAME: z.string().min(1),
  ORGANIZATION_TABLE_NAME: z.string().min(1),
  /** The `User` model's table. Created here via IAM, and read for `organizationId`. */
  USER_TABLE_NAME: z.string().min(1),
})

export const env = parseEnv(envSchema, 'ensure-user-record')
