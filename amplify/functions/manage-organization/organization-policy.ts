/**
 * The pure argument rules the organization actions share. Each refuses with a catalog code (`apiError`).
 */
import { apiError, argumentError, argumentRequired } from '../shared/api-error'
import { cleanPublicName, isReservedPublicName } from '../shared/normalize-public-name'
import { readStorageKey } from '../shared/read-storage-key'
import type { SecurityPolicyRecord } from './organization-store'

const MEMBER_NAME_MAX_LENGTH = 50
const DATA_RESIDENCY_MAX_LENGTH = 64
const AUTO_SIGN_OUT_MIN_MINUTES = 5
const AUTO_SIGN_OUT_MAX_MINUTES = 1440

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/** A full name for an invited member, cleaned, or the refusal for one that is empty, too long or reserved. */
export function readMemberName(raw: string | null | undefined): string {
  const fullName = cleanPublicName(raw ?? '')
  if (!fullName) {
    throw argumentRequired('fullName')
  }
  if ([...fullName].length > MEMBER_NAME_MAX_LENGTH) {
    throw apiError('FULL_NAME_TOO_LONG', { details: { maxLength: MEMBER_NAME_MAX_LENGTH } })
  }
  if (isReservedPublicName(fullName)) {
    throw apiError('FULL_NAME_RESERVED')
  }
  return fullName
}

/** An organization name a screen renders: cleaned, and refused when it trades on the platform's name. */
export function readOrganizationName(raw: string | null | undefined): string {
  const name = cleanPublicName(raw ?? '')
  if (!name) {
    throw argumentRequired('name')
  }
  if (isReservedPublicName(name)) {
    throw apiError('ORGANIZATION_NAME_RESERVED')
  }
  return name
}

/** An organization name for an update, or undefined when the argument is omitted or null. */
export function readOptionalOrganizationName(raw: string | null | undefined): string | undefined {
  return raw === undefined || raw === null ? undefined : readOrganizationName(raw)
}

/** An email, lowercased and shape-checked. */
export function readEmail(raw: string | null | undefined): string {
  const email = raw?.trim().toLowerCase() ?? ''
  if (!EMAIL.test(email)) {
    throw argumentError('ARGUMENT_INVALID', 'email', { problem: 'not an email address' })
  }
  return email
}

/** A storage key under `zone/`, or `ARGUMENT_INVALID` naming `field`. */
export function readZoneKey(rawKey: string, zone: string, field: string): string {
  const result = readStorageKey(rawKey, zone)
  if ('problem' in result) {
    throw argumentError('ARGUMENT_INVALID', field, { problem: result.problem })
  }
  return result.key
}

/** The `organizationId` argument, trimmed, or `ARGUMENT_REQUIRED`. */
export function readOrganizationId(organizationId: string | null | undefined): string {
  const value = organizationId?.trim()
  if (!value) {
    throw argumentRequired('organizationId')
  }
  return value
}

/** A data residency region name. The list of regions is not specified yet, so only shape is checked. */
export function readDataResidencyRegion(raw: unknown): string {
  const region = typeof raw === 'string' ? raw.trim() : ''
  if (!region || region.length > DATA_RESIDENCY_MAX_LENGTH) {
    throw argumentError('ARGUMENT_INVALID', 'dataResidencyRegion', {
      maxLength: DATA_RESIDENCY_MAX_LENGTH,
    })
  }
  return region
}

/**
 * The security policy fields an admin sends. A null field is unchanged. `autoSignOutMinutes` is 5 to 1440, or 0 to
 * clear the window.
 *
 * Prep for the future: single sign-on is refused until an identity-provider integration exists. Setting it false is
 * always allowed.
 */
export function readSecurityPolicyChange(args: {
  autoSignOutMinutes?: number | null
  singleSignOnEnabled?: boolean | null
  twoFactorRequired?: boolean | null
}): Partial<SecurityPolicyRecord> {
  if (args.singleSignOnEnabled === true) {
    throw apiError('ORGANIZATION_SINGLE_SIGN_ON_NOT_AVAILABLE')
  }
  const change: Partial<SecurityPolicyRecord> = {}
  if (args.singleSignOnEnabled === false) {
    change.singleSignOnEnabled = false
  }
  if (args.twoFactorRequired !== undefined && args.twoFactorRequired !== null) {
    change.twoFactorRequired = args.twoFactorRequired
  }
  const minutes = args.autoSignOutMinutes
  if (minutes === undefined || minutes === null) {
    return change
  }
  if (minutes === 0) {
    change.autoSignOutMinutes = null
    return change
  }
  if (
    !Number.isInteger(minutes) ||
    minutes < AUTO_SIGN_OUT_MIN_MINUTES ||
    minutes > AUTO_SIGN_OUT_MAX_MINUTES
  ) {
    throw argumentError('ARGUMENT_INVALID', 'autoSignOutMinutes', {
      clear: 0,
      max: AUTO_SIGN_OUT_MAX_MINUTES,
      min: AUTO_SIGN_OUT_MIN_MINUTES,
    })
  }
  change.autoSignOutMinutes = minutes
  return change
}

const WEBSITE_URL_MAX_LENGTH = 200

/**
 * An http or https address, trimmed, or undefined for an empty value. Anything else, or an address longer than
 * `WEBSITE_URL_MAX_LENGTH`, is refused.
 */
export function readWebsiteUrl(raw: unknown): string | undefined {
  if (raw !== undefined && raw !== null && typeof raw !== 'string') {
    throw apiError('ORGANIZATION_WEBSITE_URL_INVALID', {
      details: { maxLength: WEBSITE_URL_MAX_LENGTH },
    })
  }
  const websiteUrl = raw?.trim() ?? ''
  if (websiteUrl === '') {
    return undefined
  }
  if (websiteUrl.length > WEBSITE_URL_MAX_LENGTH || !isHttpUrl(websiteUrl)) {
    throw apiError('ORGANIZATION_WEBSITE_URL_INVALID', {
      details: { maxLength: WEBSITE_URL_MAX_LENGTH },
    })
  }
  return websiteUrl
}

function isHttpUrl(value: string): boolean {
  try {
    const { protocol } = new URL(value)
    return protocol === 'http:' || protocol === 'https:'
  } catch {
    return false
  }
}
