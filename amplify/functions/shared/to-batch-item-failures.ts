/**
 * Reports one failed DynamoDB stream record back to Lambda. Lambda keeps the records before it and redelivers it and
 * every record after it, so a caller stops processing at the first failure.
 *
 * **`itemIdentifier` must be the record's `SequenceNumber`, and nothing else.** Lambda validates the field as a
 * sequence number and rejects the whole response when it is not one, which redelivers the entire batch. Reporting
 * `record.eventID` did exactly that, and the event source mapping logged the reason where nobody read it.
 *
 * WARNING: an empty `itemIdentifier` is invalid too, so a record without a sequence number must not be reported.
 * Returning no entry is the safe answer: the caller logs the record, and `onFailure` still routes the batch to the
 * dead-letter queue, so nothing is lost silently.
 */
import type { DynamoDBBatchItemFailure, DynamoDBRecord } from 'aws-lambda'

/**
 * The batch-item-failure entry for a record, as an array so a call site can spread it unconditionally:
 * `batchItemFailures.push(...toBatchItemFailures(record))`.
 *
 * Empty when the record carries no `SequenceNumber` (see the WARNING above). A stream record has one in practice;
 * the guard exists because the type is optional and guessing would break the whole batch.
 */
export function toBatchItemFailures(record: DynamoDBRecord): DynamoDBBatchItemFailure[] {
  const sequenceNumber = record.dynamodb?.SequenceNumber
  return sequenceNumber ? [{ itemIdentifier: sequenceNumber }] : []
}
