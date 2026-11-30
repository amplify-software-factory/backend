/**
 * The caller's own Cognito `sub` from an AppSync identity, or a thrown error.
 *
 * One copy of the check, so no handler can accept an empty-string `sub` that another refuses.
 *
 * WARNING: **this is the whole authorization model for every mutation that takes no id.** Those mutations accept no
 * `userId` argument, so a caller can only ever act on their own account (see each `resource.ts`). Weakening this
 * function widens all of them at once.
 */

import type { AppSyncIdentityCognito } from 'aws-lambda'

export function readCallerId(identity: unknown): string {
  if (identity && typeof identity === 'object' && 'sub' in identity) {
    const cognito = identity as AppSyncIdentityCognito
    if (typeof cognito.sub === 'string' && cognito.sub.length > 0) {
      return cognito.sub
    }
  }

  throw new Error('that action requires a signed-in caller')
}
