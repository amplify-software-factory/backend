/**
 * The value lists behind every schema enum, as plain `as const` arrays.
 *
 * `enums.ts` builds each `a.enum(...)` from these, and Lambdas import the same arrays to validate input, so a value
 * exists in one place only. Each feature's values live in its own `*-enum-values.ts`, spread into the lists here. No
 * `@aws-amplify/backend` import here: Lambdas and clients bundle this file.
 *
 * WARNING: every consumer handles an unknown value (a `default` branch or a UI fallback), so a new value never
 * crashes an older client.
 */

// ─────────────────────────────────────────────────────────────────────────────
// Users and sign-in
// ─────────────────────────────────────────────────────────────────────────────

/**
 * How a user signs in. EMAIL and PHONE are Cognito-native. APPLE and GOOGLE are federated, and each returns its own
 * subject id, which is not the Cognito `sub`.
 */
export const SIGN_IN_PROVIDERS = ['EMAIL', 'PHONE', 'APPLE', 'GOOGLE'] as const

export const THEME_MODES = ['DARK', 'LIGHT'] as const

export const USER_STATUSES = ['ACTIVE', 'DELETED', 'SUSPENDED'] as const

// ─────────────────────────────────────────────────────────────────────────────
// Organizations and memberships
// ─────────────────────────────────────────────────────────────────────────────

/** The owner's and admins' acts on an organization (`manageOrganization`). */
export const ORGANIZATION_ACTIONS = [
  'COMPLETE_ONBOARDING',
  'DEACTIVATE',
  'DELETE',
  'INVITE_MEMBER',
  'REACTIVATE',
  'SKIP_ONBOARDING',
  'TRANSFER_OWNERSHIP',
] as const

/** A caller's authority over one organization. The owner sits above every role; an admin holds a role of base level `ADMIN`. */
export const ORGANIZATION_AUTHORITIES = ['ADMIN', 'MEMBER', 'OWNER'] as const

/** An owner's or admin's acts on one member (`manageOrganizationMember`). */
export const ORGANIZATION_MEMBER_ACTIONS = [
  'CHANGE_ROLE',
  'REMOVE',
  'RESEND_INVITATION',
  'SUSPEND',
  'UNSUSPEND',
] as const

/**
 * Where one person's membership of one organization sits in its lifecycle.
 *
 * - INVITED: the account exists and the password is not set yet.
 * - REMOVED: the member has left. The row stays, so their former work can show *Former member*.
 */
export const ORGANIZATION_MEMBERSHIP_STATUSES = [
  'ACTIVE',
  'INVITED',
  'REMOVED',
  'SUSPENDED',
] as const

/**
 * An organization's lifecycle. Only the owner sets it.
 *
 * - DEACTIVATED: agents and automations pause, and members cannot see the organization.
 * - DELETED: a tombstone. The data purge runs separately.
 */
export const ORGANIZATION_STATUSES = ['ACTIVE', 'DEACTIVATED', 'DELETED'] as const

// ─────────────────────────────────────────────────────────────────────────────
// Onboarding
// ─────────────────────────────────────────────────────────────────────────────

/** `COMPLETED` is final: reviewing the answers later does not change it. */
export const ONBOARDING_STATUSES = ['COMPLETED', 'IN_PROGRESS', 'NOT_STARTED', 'SKIPPED'] as const

/** In flow order, not A–Z: the furthest step reached is the later one in this list. */
export const ONBOARDING_STEPS = ['PROFILE'] as const

// ─────────────────────────────────────────────────────────────────────────────
// Roles
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Role grids are stored, returned and compared (`UNCHANGED`) in list order, so a list that features spread into is
 * kept A–Z whatever order the spreads come in.
 */
function sortedValues<const T extends readonly string[]>(values: T): T {
  return [...values].sort() as readonly string[] as T
}

export const APPROVAL_ABILITIES = sortedValues(['MANAGE_MEMBERS'])

/** The acts on an existing role beyond editing its fields (`manageOrganizationRole`). */
export const ORGANIZATION_ROLE_ACTIONS = ['DELETE'] as const

/** `NO_ACCESS` hides the feature. */
export const ROLE_ACCESS_LEVELS = ['EDIT', 'NO_ACCESS', 'VIEW'] as const

/**
 * Only `ADMIN` carries authority today. The others are labels until the open question in
 * `spec-organization-and-roles.md` is answered.
 */
export const ROLE_BASE_LEVELS = ['ADMIN', 'MANAGER', 'RESTRICTED', 'STANDARD'] as const

/** Acts a role may take beyond its feature access. */
export const ROLE_CAPABILITIES = ['BUY_CREDITS'] as const

/** Notifications and a member's own settings are always on, so they are not features. */
export const ROLE_FEATURES = sortedValues(['BILLING_AND_PLANS', 'TEAM_AND_ACCESS'])

// ─────────────────────────────────────────────────────────────────────────────
// Legal and audit
// ─────────────────────────────────────────────────────────────────────────────

/**
 * - USER: the account holder, or another user acting on a record.
 * - STAFF: our own staff acting through the admin tooling.
 * - SYSTEM: an automated transition with no human author.
 */
export const AUDIT_AUTHOR_TYPES = ['USER', 'STAFF', 'SYSTEM'] as const

/** `PUBLIC` is also visible to the owner of the record the entry concerns. */
export const AUDIT_ENTRY_VISIBILITIES = ['PRIVATE', 'PUBLIC'] as const

/** One value per distinct document: a new document gets a new value rather than bundling into an existing one. */
export const LEGAL_DOCUMENT_TYPES = ['PRIVACY_POLICY', 'TERMS_OF_USE'] as const

// ─────────────────────────────────────────────────────────────────────────────
// Devices and notifications
// ─────────────────────────────────────────────────────────────────────────────

export const DEVICE_PLATFORMS = ['IOS', 'ANDROID'] as const

/** `PLATFORM` covers announcements, which a user may switch off. */
export const NOTIFICATION_CATEGORIES = ['PLATFORM'] as const

/** `IN_APP` means the notifications page and the bell. */
export const NOTIFICATION_DELIVERY_CHANNELS = [
  'EMAIL_AND_IN_APP',
  'EMAIL_ONLY',
  'IN_APP_ONLY',
] as const

// ─────────────────────────────────────────────────────────────────────────────
// Assets and operation results
// ─────────────────────────────────────────────────────────────────────────────

/** `UNCHANGED` means the record already had the requested state. That is not an error. */
export const ACTION_OUTCOMES = ['APPLIED', 'UNCHANGED'] as const

/** The client shows `Asset.placeholderHash` for any value other than `READY`. */
export const ASSET_STATUSES = ['PENDING', 'PROCESSING', 'READY', 'QUARANTINED', 'FAILED'] as const

export type ActionOutcome = (typeof ACTION_OUTCOMES)[number]
export type ApprovalAbility = (typeof APPROVAL_ABILITIES)[number]
export type AuditAuthorType = (typeof AUDIT_AUTHOR_TYPES)[number]
export type LegalDocumentType = (typeof LEGAL_DOCUMENT_TYPES)[number]
export type NotificationDeliveryChannel = (typeof NOTIFICATION_DELIVERY_CHANNELS)[number]
export type OnboardingStatus = (typeof ONBOARDING_STATUSES)[number]
export type OnboardingStep = (typeof ONBOARDING_STEPS)[number]
export type OrganizationAuthority = (typeof ORGANIZATION_AUTHORITIES)[number]
export type OrganizationMembershipStatus = (typeof ORGANIZATION_MEMBERSHIP_STATUSES)[number]
export type OrganizationStatus = (typeof ORGANIZATION_STATUSES)[number]
export type RoleAccessLevel = (typeof ROLE_ACCESS_LEVELS)[number]
export type RoleBaseLevel = (typeof ROLE_BASE_LEVELS)[number]
export type RoleCapability = (typeof ROLE_CAPABILITIES)[number]
export type RoleFeature = (typeof ROLE_FEATURES)[number]
export type ThemeMode = (typeof THEME_MODES)[number]
export type UserStatus = (typeof USER_STATUSES)[number]
