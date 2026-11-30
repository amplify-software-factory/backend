/**
 * Shared enums, spread into the schema via `...enums`. Models reference them with `a.ref('Name')`.
 *
 * The values and what each one means live in `./enum-values.ts`, which Lambdas import too. A feature's enums live in
 * its own `*-enums.ts`, spread at the end. Use an enum when the value set is closed and bound to an ops or legal
 * decision. Use a string when the set is open or changes often: each new enum value needs a deploy and a coordinated
 * client update.
 */

import { a } from '@aws-amplify/backend'
import {
  ACTION_OUTCOMES,
  APPROVAL_ABILITIES,
  ASSET_STATUSES,
  AUDIT_AUTHOR_TYPES,
  AUDIT_ENTRY_VISIBILITIES,
  DEVICE_PLATFORMS,
  LEGAL_DOCUMENT_TYPES,
  NOTIFICATION_CATEGORIES,
  NOTIFICATION_DELIVERY_CHANNELS,
  ONBOARDING_STATUSES,
  ONBOARDING_STEPS,
  ORGANIZATION_ACTIONS,
  ORGANIZATION_AUTHORITIES,
  ORGANIZATION_MEMBER_ACTIONS,
  ORGANIZATION_MEMBERSHIP_STATUSES,
  ORGANIZATION_ROLE_ACTIONS,
  ORGANIZATION_STATUSES,
  ROLE_ACCESS_LEVELS,
  ROLE_BASE_LEVELS,
  ROLE_CAPABILITIES,
  ROLE_FEATURES,
  SIGN_IN_PROVIDERS,
  THEME_MODES,
  USER_STATUSES,
} from './enum-values'

export const enums = {
  // ─── Users and sign-in ───
  // WARNING: do not rename this to `AuthProvider`. Amplify's `@auth` directive declares its own `AuthProvider` enum,
  // and synth fails with `Unknown type AuthProvider`. `typecheck` does not catch it because `a.ref()` takes a string.
  SignInProvider: a.enum(SIGN_IN_PROVIDERS),
  ThemeMode: a.enum(THEME_MODES),
  UserStatus: a.enum(USER_STATUSES),

  // ─── Organizations and memberships ───
  OrganizationAction: a.enum(ORGANIZATION_ACTIONS),
  OrganizationAuthority: a.enum(ORGANIZATION_AUTHORITIES),
  OrganizationMemberAction: a.enum(ORGANIZATION_MEMBER_ACTIONS),
  OrganizationMembershipStatus: a.enum(ORGANIZATION_MEMBERSHIP_STATUSES),
  OrganizationStatus: a.enum(ORGANIZATION_STATUSES),

  // ─── Onboarding ───
  OnboardingStatus: a.enum(ONBOARDING_STATUSES),
  OnboardingStep: a.enum(ONBOARDING_STEPS),

  // ─── Roles ───
  ApprovalAbility: a.enum(APPROVAL_ABILITIES),
  OrganizationRoleAction: a.enum(ORGANIZATION_ROLE_ACTIONS),
  RoleAccessLevel: a.enum(ROLE_ACCESS_LEVELS),
  RoleBaseLevel: a.enum(ROLE_BASE_LEVELS),
  RoleCapability: a.enum(ROLE_CAPABILITIES),
  RoleFeature: a.enum(ROLE_FEATURES),

  // ─── Legal and audit ───
  AuditAuthorType: a.enum(AUDIT_AUTHOR_TYPES),
  AuditEntryVisibility: a.enum(AUDIT_ENTRY_VISIBILITIES),
  LegalDocumentType: a.enum(LEGAL_DOCUMENT_TYPES),

  // ─── Devices and notifications ───
  DevicePlatform: a.enum(DEVICE_PLATFORMS),
  NotificationCategory: a.enum(NOTIFICATION_CATEGORIES),
  NotificationDeliveryChannel: a.enum(NOTIFICATION_DELIVERY_CHANNELS),

  // ─── Assets and operation results ───
  ActionOutcome: a.enum(ACTION_OUTCOMES),
  AssetStatus: a.enum(ASSET_STATUSES),
}
