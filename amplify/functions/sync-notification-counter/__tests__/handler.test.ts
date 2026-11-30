/**
 * Tests for what the handler owns beyond the delta rules, which have their own file.
 *
 *   1. **A negative badge is impossible.** The decrement carries a floor guard, and no unused expression value
 *      rides along on the increment — DynamoDB rejects the whole request for one.
 *   2. **The first bad record stops the batch.** It comes back as a `batchItemFailure` rather than throwing, and
 *      no later record is applied, because Lambda redelivers every record from the failed one on.
 *   3. **A record with no recipient is dropped, not failed.** Retrying cannot conjure a recipient, and a poison
 *      record would stall the badge for every other user sharing the shard.
 */

import { DynamoDBDocumentClient, UpdateCommand } from '@aws-sdk/lib-dynamodb'
import type { AttributeValue, DynamoDBStreamEvent } from 'aws-lambda'
import { mockClient } from 'aws-sdk-client-mock'
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'

const testEnv = { ENVIRONMENT: 'test', USER_TABLE_NAME: 'User-test-NONE' }

const documentMock = mockClient(DynamoDBDocumentClient)

function streamEvent(
  records: {
    eventID: string
    eventName: 'INSERT' | 'MODIFY' | 'REMOVE'
    newImage?: Record<string, AttributeValue>
    oldImage?: Record<string, AttributeValue>
  }[],
): DynamoDBStreamEvent {
  return {
    // `SequenceNumber` is derived from `eventID` rather than equal to it, so a handler reporting the wrong
    // field fails this suite — which is exactly the regression that shipped once. Lambda validates
    // `itemIdentifier` as a sequence number and rejects the whole response when given an `eventID`.
    Records: records.map(({ eventID, eventName, newImage, oldImage }) => ({
      dynamodb: { NewImage: newImage, OldImage: oldImage, SequenceNumber: `seq-${eventID}` },
      eventID,
      eventName,
    })),
  } as DynamoDBStreamEvent
}

const unread = { recipientUserId: { S: 'user-1' } } as Record<string, AttributeValue>
const read = {
  readAt: { S: '2026-09-14T10:00:00.000Z' },
  recipientUserId: { S: 'user-1' },
} as Record<string, AttributeValue>

describe('sync-notification-counter handler', () => {
  let handler: typeof import('../handler').handler

  beforeAll(async () => {
    Object.assign(process.env, testEnv)
    // The env Zod runs at import time, so the module is loaded after the variables are set.
    handler = (await import('../handler')).handler
  })

  beforeEach(() => {
    documentMock.reset()
    documentMock.on(UpdateCommand).resolves({})
  })

  afterEach(() => {
    documentMock.reset()
  })

  it('increments the recipient and sends no unused expression value', async () => {
    await handler(
      streamEvent([{ eventID: '1', eventName: 'INSERT', newImage: unread }]),
      {} as never,
      () => {},
    )

    const calls = documentMock.commandCalls(UpdateCommand)
    expect(calls).toHaveLength(1)

    const input = calls[0].args[0].input
    expect(input.Key).toEqual({ id: 'user-1' })
    expect(input.TableName).toBe(testEnv.USER_TABLE_NAME)
    expect(input.ConditionExpression).toBe('attribute_exists(id)')
    expect(input.ExpressionAttributeValues).toMatchObject({ ':delta': 1, ':zeroBase': 0 })
    // DynamoDB rejects the request outright for a value no expression references.
    expect(input.ExpressionAttributeValues).not.toHaveProperty(':zero')
  })

  it('floors the decrement so the badge cannot go negative', async () => {
    await handler(
      streamEvent([{ eventID: '1', eventName: 'MODIFY', newImage: read, oldImage: unread }]),
      {} as never,
      () => {},
    )

    const input = documentMock.commandCalls(UpdateCommand)[0].args[0].input
    expect(input.ConditionExpression).toBe(
      'attribute_exists(id) AND (attribute_not_exists(#count) OR #count > :zero)',
    )
    expect(input.ExpressionAttributeValues).toMatchObject({
      ':delta': -1,
      ':zero': 0,
      ':zeroBase': 1,
    })
  })

  it('writes nothing for an edit that is not a read-state change', async () => {
    const retitled = { ...unread, title: { S: 'Bob is free now' } } as Record<
      string,
      AttributeValue
    >

    const result = await handler(
      streamEvent([{ eventID: '1', eventName: 'MODIFY', newImage: retitled, oldImage: unread }]),
      {} as never,
      () => {},
    )

    expect(documentMock.commandCalls(UpdateCommand)).toHaveLength(0)
    expect(result).toEqual({ batchItemFailures: [] })
  })

  it('stops at the first failed record, so the replay does not count a later one twice', async () => {
    documentMock
      .on(UpdateCommand)
      .resolvesOnce({})
      .rejectsOnce(new Error('throughput exceeded'))
      .resolves({})

    const result = await handler(
      streamEvent([
        { eventID: 'first', eventName: 'INSERT', newImage: unread },
        { eventID: 'bad', eventName: 'INSERT', newImage: unread },
        { eventID: 'later', eventName: 'INSERT', newImage: unread },
      ]),
      {} as never,
      () => {},
    )

    expect(result).toEqual({ batchItemFailures: [{ itemIdentifier: 'seq-bad' }] })
    // Lambda replays from `seq-bad`, which redelivers `later`; applying it now would count it twice.
    expect(documentMock.commandCalls(UpdateCommand)).toHaveLength(2)
  })

  it('drops a record with no recipient instead of failing it forever', async () => {
    const result = await handler(
      streamEvent([{ eventID: '1', eventName: 'INSERT', newImage: {} }]),
      {} as never,
      () => {},
    )

    expect(documentMock.commandCalls(UpdateCommand)).toHaveLength(0)
    // Not a batch failure: a retry cannot produce a recipient, and a poison record would stall the shard.
    expect(result).toEqual({ batchItemFailures: [] })
  })
})
