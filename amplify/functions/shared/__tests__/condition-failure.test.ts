/**
 * Tests for "did somebody else get there first?".
 *
 * Every write path in this backend guards with a condition, so every one has to tell a **lost race** apart from
 * a **fault**: the first is a refusal a caller can act on, the second is a 500. The two SDK shapes that mean the
 * same thing are the trap — a plain conditional write reports `ConditionalCheckFailedException` by name, while a
 * transaction reports `TransactionCanceledException` and puts the reason codes in `CancellationReasons`, so the
 * name alone says nothing.
 *
 * Getting this wrong in the permissive direction turns a genuine fault into a friendly refusal and hides an
 * outage; getting it wrong in the strict direction surfaces "you already voted" as a server error.
 */

import { describe, expect, it } from 'vitest'
import { failedConditionIndexes, isConditionFailure } from '../condition-failure'

/** A `TransactionCanceledException` as the SDK shapes it, with the PascalCase reasons it carries. */
function transactionCancelled(codes: (string | undefined)[]): Error {
  const error = new Error('Transaction cancelled')
  error.name = 'TransactionCanceledException'

  return Object.assign(error, {
    CancellationReasons: codes.map((code) => (code === undefined ? {} : { Code: code })),
  })
}

function named(name: string): Error {
  const error = new Error(name)
  error.name = name

  return error
}

describe('isConditionFailure', () => {
  it('recognises a plain conditional write losing its condition', () => {
    expect(isConditionFailure(named('ConditionalCheckFailedException'))).toBe(true)
  })

  it('recognises a transaction cancelled by a failed condition', () => {
    expect(isConditionFailure(transactionCancelled(['ConditionalCheckFailed', 'None']))).toBe(true)
  })

  it('reads past items that carry no reason code', () => {
    expect(isConditionFailure(transactionCancelled([undefined, 'ConditionalCheckFailed']))).toBe(
      true,
    )
  })

  // A transaction cancelled for any other reason is a fault, and reporting it as a refusal would hide it.
  it.each([
    ['throughput', ['ThrottlingError']],
    ['a capacity limit', ['TransactionConflict']],
    ['no reasons at all', []],
  ])('treats a transaction cancelled by %s as a fault', (_label, codes) => {
    expect(isConditionFailure(transactionCancelled(codes))).toBe(false)
  })

  it('treats a cancellation whose reasons are not an array as a fault', () => {
    const error = named('TransactionCanceledException')
    Object.assign(error, { CancellationReasons: 'ConditionalCheckFailed' })

    expect(isConditionFailure(error)).toBe(false)
  })

  it.each([
    ['another SDK error', named('ResourceNotFoundException')],
    ['a plain Error', new Error('boom')],
    ['null', null],
    ['undefined', undefined],
    ['a string', 'ConditionalCheckFailedException'],
    ['a number', 42],
  ])('treats %s as a fault', (_label, thrown) => {
    expect(isConditionFailure(thrown)).toBe(false)
  })
})

describe('failedConditionIndexes', () => {
  it('returns the positions of the items that failed a condition, preserving index', () => {
    expect(
      failedConditionIndexes(transactionCancelled(['None', 'None', 'ConditionalCheckFailed'])),
    ).toEqual([2])
  })

  it('preserves the index past items carrying no reason code', () => {
    expect(
      failedConditionIndexes(transactionCancelled([undefined, 'ConditionalCheckFailed'])),
    ).toEqual([1])
  })

  it('returns every failed position when more than one item lost its condition', () => {
    expect(
      failedConditionIndexes(
        transactionCancelled(['ConditionalCheckFailed', 'None', 'ConditionalCheckFailed']),
      ),
    ).toEqual([0, 2])
  })

  it('returns an empty array when a transaction failed for another reason', () => {
    expect(failedConditionIndexes(transactionCancelled(['ThrottlingError', 'None']))).toEqual([])
  })

  // A single-write `ConditionalCheckFailedException` carries no per-item reasons — it is not the transaction
  // shape, so it yields no indexes even though `isConditionFailure` recognises it.
  it('returns an empty array for a plain conditional write, not the transaction shape', () => {
    expect(failedConditionIndexes(named('ConditionalCheckFailedException'))).toEqual([])
  })

  it('returns an empty array when the reasons are not an array', () => {
    const error = named('TransactionCanceledException')
    Object.assign(error, { CancellationReasons: 'ConditionalCheckFailed' })

    expect(failedConditionIndexes(error)).toEqual([])
  })

  it.each([
    ['null', null],
    ['undefined', undefined],
    ['a string', 'TransactionCanceledException'],
    ['a plain Error', new Error('boom')],
    ['another SDK error', named('ResourceNotFoundException')],
  ])('returns an empty array for %s', (_label, thrown) => {
    expect(failedConditionIndexes(thrown)).toEqual([])
  })
})
