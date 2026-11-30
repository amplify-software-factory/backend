import { DynamoDBClient } from '@aws-sdk/client-dynamodb'
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb'

/** The one document client every store in this Lambda uses. */
export const documentClient = DynamoDBDocumentClient.from(new DynamoDBClient({}))
