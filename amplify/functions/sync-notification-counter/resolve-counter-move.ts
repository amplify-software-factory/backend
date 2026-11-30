/**
 * How one `Notification` stream record moves `User.unreadNotificationCount`. Pure, so every branch can be tested on
 * plain values.
 *
 * WARNING: **never drop the REMOVE case.** A notification nobody opened expires through TTL. If its deletion did not
 * decrement, the badge would keep counting a row that no longer exists, and nothing else reconciles it.
 *
 * Only the `readAt` transition moves the counter. A change to the title, body or route is not a read-state change.
 */

import type { AttributeValue } from 'aws-lambda'

type StreamImage = Record<string, AttributeValue> | undefined

export interface CounterMove {
  delta: -1 | 0 | 1
  /** Absent when the record carries no recipient, which is a malformed row rather than a no-op. */
  recipientUserId: string | undefined
}

function readString(image: StreamImage, field: string): string | undefined {
  const attribute = image?.[field]

  if (!attribute || attribute.NULL === true) {
    return undefined
  }

  return typeof attribute.S === 'string' && attribute.S.length > 0 ? attribute.S : undefined
}

function isUnread(image: StreamImage): boolean {
  return readString(image, 'readAt') === undefined
}

/**
 * The counter move one record implies.
 *
 * @param eventName The stream event kind. An unrecognised value yields a zero delta rather than a guess.
 */
export function resolveCounterMove({
  eventName,
  newImage,
  oldImage,
}: {
  eventName: string | undefined
  newImage: StreamImage
  oldImage: StreamImage
}): CounterMove {
  // REMOVE carries no new image, so the recipient can only come from the old one.
  const recipientUserId =
    readString(newImage, 'recipientUserId') ?? readString(oldImage, 'recipientUserId')

  switch (eventName) {
    case 'INSERT':
      return { delta: isUnread(newImage) ? 1 : 0, recipientUserId }

    case 'MODIFY': {
      const wasUnread = isUnread(oldImage)
      const nowUnread = isUnread(newImage)

      if (wasUnread === nowUnread) {
        return { delta: 0, recipientUserId }
      }

      // Read is the only direction the product offers today. The reverse is handled anyway, because a
      // one-directional guard would silently corrupt the count the day *mark as unread* is added.
      return { delta: nowUnread ? 1 : -1, recipientUserId }
    }

    case 'REMOVE':
      return { delta: isUnread(oldImage) ? -1 : 0, recipientUserId }

    default:
      return { delta: 0, recipientUserId }
  }
}
