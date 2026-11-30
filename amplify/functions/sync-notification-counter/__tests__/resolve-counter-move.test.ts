/**
 * The REMOVE cases matter most: `Notification` carries a 30-day TTL, so rows vanish unread as a matter of
 * course, and a missing decrement there drifts the badge upward permanently with no sweep to reconcile it.
 */

import type { AttributeValue } from 'aws-lambda'
import { describe, expect, it } from 'vitest'
import { resolveCounterMove } from '../resolve-counter-move'

function image(fields: Record<string, string | null>): Record<string, AttributeValue> {
  return Object.fromEntries(
    Object.entries(fields).map(([key, value]) => [
      key,
      (value === null ? { NULL: true } : { S: value }) as AttributeValue,
    ]),
  )
}

const unread = image({ recipientUserId: 'user-1' })
const read = image({ readAt: '2026-09-14T10:00:00.000Z', recipientUserId: 'user-1' })

describe('resolveCounterMove', () => {
  it('counts a new unread notification', () => {
    expect(
      resolveCounterMove({ eventName: 'INSERT', newImage: unread, oldImage: undefined }),
    ).toEqual({ delta: 1, recipientUserId: 'user-1' })
  })

  it('does not count a notification that arrived already read', () => {
    expect(
      resolveCounterMove({ eventName: 'INSERT', newImage: read, oldImage: undefined }),
    ).toEqual({
      delta: 0,
      recipientUserId: 'user-1',
    })
  })

  it('decrements when readAt goes from unset to set', () => {
    expect(resolveCounterMove({ eventName: 'MODIFY', newImage: read, oldImage: unread })).toEqual({
      delta: -1,
      recipientUserId: 'user-1',
    })
  })

  it('increments when a row is marked unread again', () => {
    expect(resolveCounterMove({ eventName: 'MODIFY', newImage: unread, oldImage: read })).toEqual({
      delta: 1,
      recipientUserId: 'user-1',
    })
  })

  it('ignores an edit that does not change the read state', () => {
    const retitled = image({ recipientUserId: 'user-1', title: 'Bob is free now' })

    expect(
      resolveCounterMove({ eventName: 'MODIFY', newImage: retitled, oldImage: unread }),
    ).toEqual({
      delta: 0,
      recipientUserId: 'user-1',
    })
  })

  it('decrements when an unread row is deleted, which is what TTL does', () => {
    expect(
      resolveCounterMove({ eventName: 'REMOVE', newImage: undefined, oldImage: unread }),
    ).toEqual({
      delta: -1,
      recipientUserId: 'user-1',
    })
  })

  it('does not decrement twice when an already-read row is deleted', () => {
    expect(
      resolveCounterMove({ eventName: 'REMOVE', newImage: undefined, oldImage: read }),
    ).toEqual({
      delta: 0,
      recipientUserId: 'user-1',
    })
  })

  it('treats an explicit NULL readAt as unread', () => {
    const nulled = image({ readAt: null, recipientUserId: 'user-1' })

    expect(
      resolveCounterMove({ eventName: 'INSERT', newImage: nulled, oldImage: undefined }),
    ).toEqual({ delta: 1, recipientUserId: 'user-1' })
  })

  it('reports a missing recipient rather than guessing one', () => {
    expect(
      resolveCounterMove({ eventName: 'INSERT', newImage: image({}), oldImage: undefined }),
    ).toEqual({ delta: 1, recipientUserId: undefined })
  })

  it('yields no delta for an unrecognised event kind', () => {
    expect(
      resolveCounterMove({ eventName: undefined, newImage: unread, oldImage: undefined }),
    ).toEqual({ delta: 0, recipientUserId: 'user-1' })
  })
})
