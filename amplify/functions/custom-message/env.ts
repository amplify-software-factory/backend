/**
 * Validated environment for the custom-message Lambda. Injected by `config/web-app-config.ts` through `resource.ts`.
 *
 * Read on every call, not once per cold start: the handler must never throw, and the tests set the value per case.
 */
import { z } from 'zod'
import { parseEnv } from '../shared/parse-env'

const envSchema = z.object({
  /** Space-separated web app origins. Unset means the handler sends the pool's static invitation template. */
  WEB_APP_ORIGINS: z.string().optional(),
})
export function readEnv(): z.infer<typeof envSchema> {
  return parseEnv(envSchema, 'custom-message')
}
