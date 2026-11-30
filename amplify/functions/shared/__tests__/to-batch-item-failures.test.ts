/**
 * Tests for the stream batch-failure entry. The identifier must be the sequence number, and a record without one
 * must produce no entry, because an empty identifier fails the whole response.
 */
import type { DynamoDBRecord } from 'aws-lambda'
import { describe, expect, it } from 'vitest'
import { toBatchItemFailures } from '../to-batch-item-failures'

describe('toBatchItemFailures', () => {
  it('reports the record by its sequence number', () => {
    const record = { dynamodb: { SequenceNumber: '000123' }, eventID: 'event-1' } as DynamoDBRecord

    expect(toBatchItemFailures(record)).toEqual([{ itemIdentifier: '000123' }])
  })

  it('reports nothing for a record without a sequence number', () => {
    const record = { dynamodb: {}, eventID: 'event-1' } as DynamoDBRecord

    expect(toBatchItemFailures(record)).toEqual([])
  })

  it('reports nothing when the record has no stream payload', () => {
    expect(toBatchItemFailures({} as DynamoDBRecord)).toEqual([])
  })
})
