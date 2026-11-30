/**
 * The caller's own Cognito `sub` from an AppSync identity, or `null` when there is none.
 *
 * The Guest-tolerant sibling of `./read-caller-id.ts`. That one throws, because it guards a mutation a Guest must not
 * reach. This one serves `actor.ts`, which classifies the caller, so a Guest is an answer, not an error: the absence
 * of a `sub` is an expected state, not a fault.
 *
 * WARNING: **do not use this where authorization depends on the caller.** A path that must act only on the
 * caller's own behalf uses `readCallerId`, which refuses a Guest. This returns `null` and lets the caller
 * decide, which is only safe where the action carries no authority of its own.
 */

import type { AppSyncIdentityCognito } from 'aws-lambda'

export function readOptionalCallerId(identity: unknown): string | null {
  if (identity && typeof identity === 'object' && 'sub' in identity) {
    const cognito = identity as AppSyncIdentityCognito
    if (typeof cognito.sub === 'string' && cognito.sub.length > 0) {
      return cognito.sub
    }
  }

  return null
}
