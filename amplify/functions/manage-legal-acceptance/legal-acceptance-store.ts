/**
 * The `LegalAcceptance` table: the only file in this Lambda that names it. Append only: a row is never updated or
 * deleted.
 */
import { PutCommand, QueryCommand } from '@aws-sdk/lib-dynamodb'
import { documentClient } from './document-client'
import { env } from './env'

/** The caller's newest row for one document. The index is read newest-first, since the latest row is the state. */
export async function getLatestLegalAcceptance(
  userId: string,
  documentType: string,
): Promise<Record<string, unknown> | undefined> {
  const response = await documentClient.send(
    new QueryCommand({
      ExpressionAttributeValues: { ':userId': userId },
      IndexName: 'UserIdIndex',
      KeyConditionExpression: 'userId = :userId',
      ScanIndexForward: false,
      TableName: env.LEGAL_ACCEPTANCE_TABLE_NAME,
    }),
  )
  // Not filtered server-side, so the document type is picked here.
  return response.Items?.find((row) => row.documentType === documentType)
}

/** Append a row; an id collision fails rather than overwriting. */
export async function putLegalAcceptance(row: Record<string, unknown>): Promise<void> {
  await documentClient.send(
    new PutCommand({
      ConditionExpression: 'attribute_not_exists(id)',
      Item: row,
      TableName: env.LEGAL_ACCEPTANCE_TABLE_NAME,
    }),
  )
}
