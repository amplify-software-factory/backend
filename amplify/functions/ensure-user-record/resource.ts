import { defineFunction } from '@aws-amplify/backend'

/**
 * ensure-user-record: creates the caller's `User` and `AuthIdentity` rows when they are missing. Those models
 * disable the generated `create`, so no client can write any of them.
 *
 * WARNING: **do not add an argument to `ensureUserRecord`.** The subject comes from `event.identity.sub` and
 * every server-owned field is a constant in the handler, so an argument is the only way a caller could
 * choose server-owned state. Anything a caller legitimately supplies gets its own mutation.
 *
 * **It is a client-invoked mutation rather than a Cognito post-confirmation trigger because that trigger
 * cannot deploy** — the table grant it needs is an auth→data edge while `defaultAuthorizationMode: 'userPool'`
 * already points data→auth, and neither `resourceGroupName` escapes the cycle. Observed, not theoretical.
 *
 * `resourceGroupName: 'data'` is safe here only because nothing in the auth stack references this function;
 * that combination is what produced the cycle. `timeoutSeconds: 15` covers the worst case: the Cognito profile
 * read, each conditional write and the invitation's activation, one after another.
 */
export const ensureUserRecord = defineFunction({
  entry: './handler.ts',
  memoryMB: 512,
  name: 'ensure-user-record',
  resourceGroupName: 'data',
  timeoutSeconds: 15,
})
