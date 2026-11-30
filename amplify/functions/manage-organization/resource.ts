import { defineFunction } from '@aws-amplify/backend'

/**
 * manage-organization: organizations, their members and roles, the features an organization owns, and the reads
 * members make about them.
 *
 * WARNING: on `User` the function creates an invitee's row and sets or clears `organizationId`, nothing else. An IAM
 * condition holds its update to that attribute; a user's own fields are changed only by `manage-account`.
 *
 * `timeoutSeconds: 20` covers the invitation: a Cognito create, a few reads, and one transaction across three tables.
 */
export const manageOrganization = defineFunction({
  entry: './handler.ts',
  memoryMB: 512,
  name: 'manage-organization',
  resourceGroupName: 'data',
  timeoutSeconds: 20,
})
