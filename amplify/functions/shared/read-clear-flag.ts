import { argumentError } from './api-error'

/**
 * Whether a `clear…` flag asks to clear `field`. Sending the flag with a value for the same field is contradictory
 * and refused, so a client bug cannot silently pick one.
 */
export function readClearFlag(
  clear: boolean | null | undefined,
  given: unknown,
  field: string,
): boolean {
  if (clear !== true) {
    return false
  }
  if (given !== undefined && given !== null) {
    throw argumentError('ARGUMENT_INVALID', field, { problem: 'sent together with its clear flag' })
  }
  return true
}
