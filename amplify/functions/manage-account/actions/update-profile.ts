/**
 * `updateProfile`: the caller's own profile and preferences. An omitted or `null` argument is unchanged.
 *
 * - `fullName` is cleaned and checked for reserved names. It cannot be cleared.
 * - `jobTitle` and `phoneNumber` are cleared by an empty string.
 * - `profileImageKey` must sit in the profile zone. `clearProfileImage` removes the photo.
 * - `notificationPreferences` replaces the stored settings as a whole.
 *
 * Every given field is written together, or none is.
 */
import type { Actor } from '../../shared/actor'
import { argumentError } from '../../shared/api-error'
import { isSameValue } from '../../shared/is-same-value'
import { readClearFlag } from '../../shared/read-clear-flag'
import { readStorageKey } from '../../shared/read-storage-key'
import {
  readFullName,
  readJobTitle,
  readNotificationPreferences,
  readPhoneNumber,
  readPreferredLanguage,
  readThemeMode,
} from '../profile-policy'
import { readActiveCallerProfile } from '../user-access'
import { type UserProfile, updateUser } from '../user-store'

interface UpdateProfileArgs {
  clearProfileImage?: boolean | null
  fullName?: string | null
  jobTitle?: string | null
  notificationPreferences?: unknown
  phoneNumber?: string | null
  preferredLanguage?: string | null
  profileImageKey?: string | null
  profileImageSizeBytes?: number | null
  themeMode?: string | null
}

function readGiven<T, R>(raw: T | null | undefined, read: (value: T) => R): R | undefined {
  return raw === undefined || raw === null ? undefined : read(raw)
}

function readProfileImageKey(raw: string): string {
  const result = readStorageKey(raw, 'profiles')
  if ('problem' in result) {
    throw argumentError('ARGUMENT_INVALID', 'profileImageKey', { problem: result.problem })
  }
  return result.key
}

function buildProfileImage(
  key: string | undefined,
  sizeBytes: number | undefined,
  stored: UserProfile['profileImage'],
): UserProfile['profileImage'] | undefined {
  if (key === undefined || (key === stored?.uri && sizeBytes === stored?.fileSizeBytes)) {
    return undefined
  }
  return { uri: key, ...(sizeBytes === undefined ? {} : { fileSizeBytes: sizeBytes }) }
}

export async function updateProfile(actor: Actor, args: UpdateProfileArgs) {
  const given = {
    fullName: readGiven(args.fullName, readFullName),
    jobTitle: readGiven(args.jobTitle, readJobTitle),
    notificationPreferences: readGiven(args.notificationPreferences, readNotificationPreferences),
    phoneNumber: readGiven(args.phoneNumber, readPhoneNumber),
    preferredLanguage: readGiven(args.preferredLanguage, readPreferredLanguage),
    themeMode: readGiven(args.themeMode, readThemeMode),
  }
  const clearProfileImage = readClearFlag(
    args.clearProfileImage,
    args.profileImageKey,
    'profileImage',
  )
  const profileImageKey = readGiven(args.profileImageKey, readProfileImageKey)
  const stored = await readActiveCallerProfile(actor.userId)

  const changes: Record<string, unknown> = Object.fromEntries(
    Object.entries(given).filter(
      ([field, value]) =>
        value !== undefined && !isSameValue(stored[field as keyof UserProfile], value),
    ),
  )
  const profileImage = buildProfileImage(
    profileImageKey,
    args.profileImageSizeBytes ?? undefined,
    stored.profileImage,
  )
  if (profileImage) {
    changes.profileImage = profileImage
  }
  if (clearProfileImage && stored.profileImage) {
    changes.profileImage = null
  }
  const changed = Object.keys(changes).length > 0
  if (changed) {
    await updateUser(actor.userId, changes)
  }

  const after = { ...stored, ...changes } as UserProfile
  return {
    fullName: after.fullName ?? null,
    jobTitle: after.jobTitle ?? null,
    notificationPreferences: after.notificationPreferences ?? null,
    outcome: changed ? 'APPLIED' : 'UNCHANGED',
    phoneNumber: after.phoneNumber ?? null,
    preferredLanguage: after.preferredLanguage ?? null,
    profileImageKey: after.profileImage?.uri ?? null,
    themeMode: after.themeMode ?? null,
  } as const
}
