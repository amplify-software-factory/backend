/**
 * The read every profile action makes before it writes: the caller's own row, mapped to its refusals.
 */
import { apiError } from '../shared/api-error'
import { getUserProfile, type UserProfile } from './user-store'

/**
 * The caller's own profile. Refuses `USER_NOT_FOUND` when `ensureUserRecord` has not run yet, and `USER_NOT_ACTIVE`
 * when the user is suspended or deleted.
 */
export async function readActiveCallerProfile(userId: string): Promise<UserProfile> {
  const profile = await getUserProfile(userId)
  if (!profile) {
    throw apiError('USER_NOT_FOUND')
  }
  if (profile.status !== 'ACTIVE') {
    throw apiError('USER_NOT_ACTIVE')
  }
  return profile
}
