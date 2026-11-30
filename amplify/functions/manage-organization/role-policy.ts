/**
 * The rules a role's name and grid must meet. Pure. Each refusal is a catalog code.
 */
import {
  ROLE_ACCESS_LEVELS,
  ROLE_BASE_LEVELS,
  ROLE_FEATURES,
  type RoleAccessLevel,
  type RoleBaseLevel,
  type RoleFeature,
} from '../../data/enum-values'
import { apiError, argumentError, argumentRequired } from '../shared/api-error'
import { isOneOf } from '../shared/is-one-of'

const ROLE_NAME_MAX_LENGTH = 60

export interface RoleFeatureGrant {
  feature: RoleFeature
  level: RoleAccessLevel
}

function refuseFeatureAccess(): never {
  throw apiError('ORGANIZATION_ROLE_FEATURE_ACCESS_INVALID', {
    fieldErrors: [{ code: 'ORGANIZATION_ROLE_FEATURE_ACCESS_INVALID', field: 'featureAccess' }],
  })
}

/** A grid with exactly one entry per feature, each at a known level, normalized to `ROLE_FEATURES` order. */
export function readFeatureAccess(raw: unknown): RoleFeatureGrant[] {
  if (!Array.isArray(raw)) {
    throw argumentError('ARGUMENT_INVALID', 'featureAccess', { problem: 'not a list' })
  }
  const levelByFeature = new Map<RoleFeature, RoleAccessLevel>()
  for (const entry of raw) {
    const { feature, level } = (entry ?? {}) as { feature?: unknown; level?: unknown }
    if (
      !isOneOf(ROLE_FEATURES, feature) ||
      !isOneOf(ROLE_ACCESS_LEVELS, level) ||
      levelByFeature.has(feature)
    ) {
      refuseFeatureAccess()
    }
    levelByFeature.set(feature, level)
  }
  if (levelByFeature.size !== ROLE_FEATURES.length) {
    refuseFeatureAccess()
  }
  return ROLE_FEATURES.map((feature) => ({
    feature,
    level: levelByFeature.get(feature) ?? 'NO_ACCESS',
  }))
}

/** A set of values, each from `allowed`, or the argument refusal naming `field`. Duplicates collapse. */
export function readAllowedList<T extends string>(
  raw: readonly unknown[] | null | undefined,
  allowed: readonly T[],
  field: string,
): T[] {
  if (raw === undefined || raw === null) {
    return []
  }
  if (!raw.every((value) => isOneOf(allowed, value))) {
    throw argumentError('ARGUMENT_INVALID', field, { allowed: [...allowed] })
  }
  return [...new Set(raw as T[])]
}

export function readBaseLevel(raw: unknown): RoleBaseLevel {
  if (!isOneOf(ROLE_BASE_LEVELS, raw)) {
    throw argumentError('ARGUMENT_INVALID', 'baseLevel', { allowed: [...ROLE_BASE_LEVELS] })
  }
  return raw
}

/** A role name, trimmed, or the refusal for one that is empty or longer than `ROLE_NAME_MAX_LENGTH`. */
export function readRoleName(raw: string): string {
  const name = raw.trim()
  if (!name) {
    throw argumentRequired('name')
  }
  if ([...name].length > ROLE_NAME_MAX_LENGTH) {
    throw apiError('ORGANIZATION_ROLE_NAME_TOO_LONG', {
      details: { maxLength: ROLE_NAME_MAX_LENGTH },
    })
  }
  return name
}
