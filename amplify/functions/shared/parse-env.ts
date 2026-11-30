import type { z } from 'zod'

/**
 * Validates a Lambda's environment and returns the parsed values. Each Lambda calls it once, at module load, so a
 * misconfigured function fails at cold start instead of on its first request.
 */
export function parseEnv<Schema extends z.ZodType>(
  schema: Schema,
  lambdaName: string,
): z.infer<Schema> {
  const parsed = schema.safeParse(process.env)
  if (!parsed.success) {
    console.error(`Invalid ${lambdaName} environment`, parsed.error.flatten())
    throw new Error(`Invalid ${lambdaName} environment`)
  }
  return parsed.data
}
