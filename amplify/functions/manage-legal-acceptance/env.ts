/**
 * Validated environment for the manage-legal-acceptance Lambda. Validated once per cold start.
 *
 * Every value is injected by `config/manage-legal-acceptance-config.ts` and resolved by CloudFormation at deploy.
 */
import { z } from 'zod'
import { parseEnv } from '../shared/parse-env'

const envSchema = z.object({
  /** Deployment environment name, used to tag structured log output. */
  ENVIRONMENT: z.string().min(1),
  /**
   * The `LegalAcceptance` table. The only table this function touches, and the only function that writes it.
   *
   * NOTE: **`manage-account` holds read on this same table and must never hold write.** It reads the
   * latest disclosure row to gate location sharing, so a function that could both write a row and act on it
   * would be able to mint its own permission — which is exactly the hole moving `create` off the client
   * closed. Two functions, one writer, one reader.
   */
  LEGAL_ACCEPTANCE_TABLE_NAME: z.string().min(1),
})

export const env = parseEnv(envSchema, 'manage-legal-acceptance')
