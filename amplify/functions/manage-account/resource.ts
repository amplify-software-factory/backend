import { defineFunction } from '@aws-amplify/backend'

/**
 * manage-account: the only write path for a user's own profile and preferences. The `User` model has no generated
 * mutations. Each argument's rule is in `profile-policy.ts`.
 *
 * WARNING: every caller comes from `event.identity.sub`. A `userId` argument would let any signed-in user rewrite
 * somebody else's profile.
 *
 * Account deletion is not in this function. It is not specified yet.
 */
export const manageAccount = defineFunction({
  entry: './handler.ts',
  memoryMB: 512,
  name: 'manage-account',
  resourceGroupName: 'data',
  timeoutSeconds: 15,
})
