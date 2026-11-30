/**
 * The `OrganizationMembership` table, as this Lambda uses it: one read by key, and the one transition it makes,
 * `INVITED` to `ACTIVE`, conditional on the status still being `INVITED`.
 */
import { GetCommand, TransactWriteCommand } from '@aws-sdk/lib-dynamodb'
import type { OrganizationMembershipStatus } from '../../data/enum-values'
import { documentClient } from './document-client'
import { env } from './env'

export interface MembershipRecord {
  id: string
  organizationId: string
  status: OrganizationMembershipStatus
}

/** One person's membership in one organization, strongly consistent, or undefined. */
export async function getMembership(
  organizationId: string,
  userId: string,
): Promise<MembershipRecord | undefined> {
  const response = await documentClient.send(
    new GetCommand({
      ConsistentRead: true,
      Key: { id: `${organizationId}#${userId}` },
      TableName: env.ORGANIZATION_MEMBERSHIP_TABLE_NAME,
    }),
  )
  return response.Item as MembershipRecord | undefined
}

/**
 * Move one membership from `INVITED` to `ACTIVE`, and append its audit entry in the same transaction. Throws a
 * condition failure if the membership is no longer `INVITED`, in which case no entry is written.
 */
export async function activateInvitation(
  invitation: MembershipRecord,
  now: string,
  auditItem: Record<string, unknown>,
): Promise<void> {
  await documentClient.send(
    new TransactWriteCommand({
      TransactItems: [
        {
          Update: {
            ConditionExpression: '#status = :invited',
            ExpressionAttributeNames: { '#status': 'status', '#updatedAt': 'updatedAt' },
            ExpressionAttributeValues: { ':active': 'ACTIVE', ':invited': 'INVITED', ':now': now },
            Key: { id: invitation.id },
            TableName: env.ORGANIZATION_MEMBERSHIP_TABLE_NAME,
            UpdateExpression: 'SET #status = :active, #updatedAt = :now',
          },
        },
        {
          Put: {
            Item: auditItem,
            TableName: env.AUDIT_LOG_TABLE_NAME,
          },
        },
      ],
    }),
  )
}
