/**
 * An `UpdateCommand` that sets every attribute given plus `updatedAt`, under a caller-chosen condition. A caller's own
 * `updatedAt` (one timestamp shared with its audit entry) replaces the default; DynamoDB refuses a path set twice.
 *
 * Shared because the organization and profile writers built this identical loop, differing only in the condition.
 * Passing the condition in is what let them collapse into one.
 *
 * **Every attribute name goes through a placeholder, not only the ones that need it.** DynamoDB's reserved
 * word list runs to several hundred entries, `name` and `status` are both on it, and a wrong guess is a
 * runtime `ValidationException` rather than a compile error.
 *
 * `EXISTS` is the ordinary condition: an `UpdateItem` on a missing key **creates** the row, so an
 * unconditional update turns a wrong id into a half-built record with none of its server-owned defaults.
 * A status guard instead means a concurrent write loses the race rather than overwriting a state somebody
 * else already moved.
 */

import { UpdateCommand } from '@aws-sdk/lib-dynamodb'

interface BuildUpdateCommandProps {
  attributes: Record<string, unknown>
  /** `EXISTS`, or a status the row must still hold. */
  condition: { existingStatus: string } | 'EXISTS'
  id: string
  tableName: string
}

export function buildUpdateCommand({
  attributes,
  condition,
  id,
  tableName,
}: BuildUpdateCommandProps): UpdateCommand {
  const { updatedAt = new Date().toISOString(), ...changedAttributes } = attributes
  const names: Record<string, string> = { '#updatedAt': 'updatedAt' }
  const values: Record<string, unknown> = { ':updatedAt': updatedAt }
  const assignments = ['#updatedAt = :updatedAt']

  for (const [key, value] of Object.entries(changedAttributes)) {
    names[`#${key}`] = key
    values[`:${key}`] = value
    assignments.push(`#${key} = :${key}`)
  }

  if (condition !== 'EXISTS') {
    names['#status'] = 'status'
    values[':expectedStatus'] = condition.existingStatus
  }

  return new UpdateCommand({
    ConditionExpression:
      condition === 'EXISTS' ? 'attribute_exists(id)' : '#status = :expectedStatus',
    ExpressionAttributeNames: names,
    ExpressionAttributeValues: values,
    Key: { id },
    TableName: tableName,
    UpdateExpression: `SET ${assignments.join(', ')}`,
  })
}
