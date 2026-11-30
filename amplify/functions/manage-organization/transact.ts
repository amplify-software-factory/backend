/**
 * The one sender of `TransactWriteItems` in this Lambda. The stores build the items, and an action sends them here
 * so that a multi-table act lands in full or not at all.
 *
 * A lost race becomes the catalog code the caller names, so the refusal says what the caller could not do.
 */
import { TransactWriteCommand, type TransactWriteCommandInput } from '@aws-sdk/lib-dynamodb'
import { apiError } from '../shared/api-error'
import type { ApiErrorCode } from '../shared/api-error-catalog'
import { isConditionFailure } from '../shared/condition-failure'
import { documentClient } from './document-client'

export type TransactItem = NonNullable<TransactWriteCommandInput['TransactItems']>[number]

/** Send the items as one transaction. A failed condition throws `raceCode`; anything else propagates. */
export async function sendTransaction(
  items: TransactItem[],
  raceCode: ApiErrorCode,
): Promise<void> {
  try {
    await documentClient.send(new TransactWriteCommand({ TransactItems: items }))
  } catch (error) {
    if (isConditionFailure(error)) {
      throw apiError(raceCode)
    }
    throw error
  }
}
