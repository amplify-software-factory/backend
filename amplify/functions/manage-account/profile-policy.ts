/**
 * The pure rules for the profile and preference fields a user writes. Each refuses with a catalog code (`apiError`).
 */
import { NOTIFICATION_DELIVERY_CHANNELS, THEME_MODES, type ThemeMode } from '../../data/enum-values'
import { apiError, argumentError, argumentRequired } from '../shared/api-error'
import { isOneOf } from '../shared/is-one-of'
import { cleanPublicName, isReservedPublicName } from '../shared/normalize-public-name'

const FULL_NAME_MAX_LENGTH = 50
const JOB_TITLE_MAX_LENGTH = 100
/** The launch languages (`product.md`), as BCP 47 tags. */
export const PREFERRED_LANGUAGES = ['en', 'zh-Hans'] as const

/** E.164: a plus sign, a non-zero country digit, then up to fourteen more digits. */
const E164 = /^\+[1-9]\d{6,14}$/

const NOTIFICATION_TOGGLES = [
  'agentRunsEnabled',
  'approvalsWaitingEnabled',
  'newInquiriesEnabled',
  'tasksAssignedEnabled',
  'weeklyDigestEnabled',
] as const

export type NotificationPreferences = Partial<
  Record<(typeof NOTIFICATION_TOGGLES)[number], boolean | null> & {
    deliveryChannel: (typeof NOTIFICATION_DELIVERY_CHANNELS)[number] | null
  }
>

/** A full name, cleaned, or the refusal for one that is empty, too long or reserved for the platform. */
export function readFullName(raw: string): string {
  const fullName = cleanPublicName(raw)
  if (!fullName) {
    throw argumentRequired('fullName')
  }
  if ([...fullName].length > FULL_NAME_MAX_LENGTH) {
    throw apiError('FULL_NAME_TOO_LONG', { details: { maxLength: FULL_NAME_MAX_LENGTH } })
  }
  if (isReservedPublicName(fullName)) {
    throw apiError('FULL_NAME_RESERVED')
  }
  return fullName
}

/** A job title, trimmed, or the refusal for one longer than the limit. An empty string clears it. */
export function readJobTitle(raw: string): string {
  const jobTitle = raw.trim()
  if ([...jobTitle].length > JOB_TITLE_MAX_LENGTH) {
    throw apiError('JOB_TITLE_TOO_LONG', { details: { maxLength: JOB_TITLE_MAX_LENGTH } })
  }
  return jobTitle
}

/** Only the known keys survive, so an unknown one is never stored. */
export function readNotificationPreferences(raw: unknown): NotificationPreferences {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw argumentError('ARGUMENT_INVALID', 'notificationPreferences', { problem: 'not an object' })
  }
  const input = raw as Record<string, unknown>
  const preferences: NotificationPreferences = {}
  for (const toggle of NOTIFICATION_TOGGLES) {
    const value = input[toggle]
    if (value !== undefined && value !== null && typeof value !== 'boolean') {
      throw argumentError('ARGUMENT_INVALID', 'notificationPreferences', {
        problem: `${toggle} is not a boolean`,
      })
    }
    if (value !== undefined) {
      preferences[toggle] = value
    }
  }
  const channel = input.deliveryChannel
  if (
    channel !== undefined &&
    channel !== null &&
    !isOneOf(NOTIFICATION_DELIVERY_CHANNELS, channel)
  ) {
    throw argumentError('ARGUMENT_INVALID', 'notificationPreferences', {
      allowed: [...NOTIFICATION_DELIVERY_CHANNELS],
    })
  }
  if (channel !== undefined) {
    preferences.deliveryChannel = channel
  }
  return preferences
}

/** A phone number in E.164 form, with spaces removed, or the refusal for anything else. An empty string clears it. */
export function readPhoneNumber(raw: string): string {
  const phoneNumber = raw.replace(/\s/g, '')
  if (phoneNumber === '') {
    return phoneNumber
  }
  if (!E164.test(phoneNumber)) {
    throw apiError('PHONE_NUMBER_INVALID', {
      fieldErrors: [{ code: 'PHONE_NUMBER_INVALID', field: 'phoneNumber' }],
    })
  }
  return phoneNumber
}

export function readPreferredLanguage(raw: unknown): (typeof PREFERRED_LANGUAGES)[number] {
  if (!isOneOf(PREFERRED_LANGUAGES, raw)) {
    throw argumentError('ARGUMENT_INVALID', 'preferredLanguage', {
      allowed: [...PREFERRED_LANGUAGES],
    })
  }
  return raw
}

export function readThemeMode(raw: unknown): ThemeMode {
  if (!isOneOf(THEME_MODES, raw)) {
    throw argumentError('ARGUMENT_INVALID', 'themeMode', { allowed: [...THEME_MODES] })
  }
  return raw
}
