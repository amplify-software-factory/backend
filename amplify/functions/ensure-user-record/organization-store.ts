import { GetCommand } from '@aws-sdk/lib-dynamodb'
import { documentClient } from './document-client'
import { env } from './env'

/** The organization's status, read strongly consistent, or undefined when no such organization exists. */
export async function getOrganizationStatus(organizationId: string): Promise<string | undefined> {
  const response = await documentClient.send(
    new GetCommand({
      ConsistentRead: true,
      Key: { id: organizationId },
      TableName: env.ORGANIZATION_TABLE_NAME,
    }),
  )
  return (response.Item as { status?: string } | undefined)?.status
}
