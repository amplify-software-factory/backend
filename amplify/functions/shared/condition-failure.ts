/**
 * The one way this backend recognises "somebody else got there first".
 *
 * Every write path here guards with a condition (`attribute_not_exists(id)` on a deterministic key, a status
 * precondition, a counter that must not go negative), so every one of them has to tell a *lost race* apart from
 * a *fault*. A lost race is usually a refusal the caller can act on: the store maps it to a catalog code.
 *
 * ─── Two SDK shapes, one meaning ───
 *
 * A single conditional write reports `ConditionalCheckFailedException` by name. A `TransactWriteItems` reports
 * `TransactionCanceledException` and puts the per-item reasons in `CancellationReasons`, so the name alone says
 * nothing: the reason codes have to be read. Both mean the same thing to a caller.
 */

// Reached by index: the field names are AWS's, and declaring them would put AWS vocabulary in our source.
function mapCancellationCodes(error: object): (string | undefined)[] {
  const reasons = (error as Record<string, unknown>).CancellationReasons
  if (!Array.isArray(reasons)) {
    return []
  }
  return reasons.map((reason) => {
    const code = (reason as Record<string, unknown> | null)?.Code
    return typeof code === 'string' ? code : undefined
  })
}

/**
 * The positions in a `TransactWriteItems`'s `CancellationReasons` whose item failed a condition, **preserving
 * index**, so a caller that put its items in a known order can map a failure back to which one lost the race.
 *
 * Returns `[]` unless the error is the transaction shape specifically. A single-write
 * `ConditionalCheckFailedException` carries no per-item reasons and so returns `[]` here.
 */
export function failedConditionIndexes(error: unknown): number[] {
  if (error === null || typeof error !== 'object') {
    return []
  }
  const name = 'name' in error ? error.name : undefined
  if (name !== 'TransactionCanceledException') {
    return []
  }
  return mapCancellationCodes(error).flatMap((code, index) =>
    code === 'ConditionalCheckFailed' ? [index] : [],
  )
}

/** Whether an unknown thrown value is a lost race on a condition rather than a fault. */
export function isConditionFailure(error: unknown): boolean {
  if (error === null || typeof error !== 'object') {
    return false
  }
  const name = 'name' in error ? error.name : undefined
  return (
    name === 'ConditionalCheckFailedException' ||
    (name === 'TransactionCanceledException' &&
      mapCancellationCodes(error).includes('ConditionalCheckFailed'))
  )
}
