/**
 * Validated environment for the manage-organization Lambda. Validated once per cold start.
 *
 * Every value is injected by `config/manage-organization-config.ts` and resolved by CloudFormation at deploy.
 */
import { z } from 'zod'
import { parseEnv } from '../shared/parse-env'

const envSchema = z.object({
  /** The `AuditLog` table. Every entry is written in the same transaction as the change it records. */
  AUDIT_LOG_TABLE_NAME: z.string().min(1),
  /** The user pool that holds member accounts. Admin calls only: create, resend, enable, disable, sign out. */
  COGNITO_USER_POOL_ID: z.string().min(1),
  /** Deployment environment name, used to tag structured log output. */
  ENVIRONMENT: z.string().min(1),
  /** One row per person per organization. */
  ORGANIZATION_MEMBERSHIP_TABLE_NAME: z.string().min(1),
  /** An organization's roles. */
  ORGANIZATION_ROLE_TABLE_NAME: z.string().min(1),
  /** The organization itself. */
  ORGANIZATION_TABLE_NAME: z.string().min(1),
  /** Read for member names, photos and emails. Written when an invitation creates a row, and for `organizationId`. */
  USER_TABLE_NAME: z.string().min(1),
})

export const env = parseEnv(envSchema, 'manage-organization')
