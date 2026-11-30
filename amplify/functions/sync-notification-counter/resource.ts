import { defineFunction } from '@aws-amplify/backend'

/**
 * sync-notification-counter: keeps `User.unreadNotificationCount` equal to the unread rows behind it.
 *
 * A stream subscriber rather than each producer incrementing: a counter kept by each producer is a rule every
 * future producer must remember, and forgetting it fails silently, as a badge short by one. The stream sees
 * whatever writes the row. The deltas, and why REMOVE is one of them: `./resolve-counter-move.ts`.
 *
 * `timeoutSeconds: 30` covers a full batch of counter updates; `memoryMB: 512` because the work is one small
 * write per record and nothing is held in memory.
 */
export const syncNotificationCounter = defineFunction({
  entry: './handler.ts',
  memoryMB: 512,
  name: 'sync-notification-counter',
  resourceGroupName: 'data',
  timeoutSeconds: 30,
})
