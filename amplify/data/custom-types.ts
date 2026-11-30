/**
 * Shared custom types, spread into the schema via `...customTypes`. Models reference them with `a.ref('Name')`.
 *
 * These are embedded in the parent item, not stored as separate rows, so they count against DynamoDB's 400 KB item
 * limit. An array that can grow without bound belongs in its own model with a GSI on the parent id.
 *
 * WARNING: never nest a counter or a balance inside a custom type. DynamoDB's atomic `ADD` only addresses a top-level
 * attribute. Nested inside a map, the same update becomes read-modify-write, and two concurrent writers lose one
 * update.
 */

import { a } from '@aws-amplify/backend'

export const customTypes = {
  // ─────────────────────────────────────────────────────────────────────────────
  // Media
  // ─────────────────────────────────────────────────────────────────────────────

  /**
   * One delivery encoding of an `Asset`: the same content at a different quality.
   *
   * `uri` stays a relative storage key, never an absolute URL, so the storage provider can change without a data
   * migration.
   *
   * @example The `hd` variant of a video
   * { label: 'hd', uri: 'videos/a1b2c3/hd.mp4', width: 1280, height: 720,
   *   fileSizeBytes: 4200000, mimeType: 'video/mp4', bitrateKbps: 2500 }
   */
  AssetVariant: a.customType({
    label: a.string(), // "hd" | "sd" today
    uri: a.string(), // Relative storage key
    width: a.integer(), // This encoding's pixels, which may differ from the source's
    height: a.integer(),
    fileSizeBytes: a.integer(),
    mimeType: a.string(),
    bitrateKbps: a.integer(), // Declared average bitrate
  }),

  /**
   * One uploaded file with its metadata. Every media field on every model uses this shape.
   *
   * `uri`, `originalUri` and `thumbnailUri` are relative storage keys, never URLs.
   *
   * `variants` takes precedence when non-empty. Read `uri` only when `variants` is empty. Never duplicate a variant
   * in `uri`.
   *
   * WARNING: the upload pipeline must strip EXIF location before the file is persisted. Phone photos carry precise
   * coordinates by default.
   *
   * `placeholderHash` is a ~28-byte ThumbHash stored in this record, decoded on the client to a blur before the image
   * loads. `thumbnailUri` is a separate file that costs a fetch.
   *
   * `mimeType` is the discriminator. Clients branch on its prefix, so there is no separate `kind` enum.
   *
   * @example A profile image
   * { mimeType: 'image/webp', uri: 'profiles/a1b2c3/avatar.webp',
   *   width: 512, height: 512, fileSizeBytes: 48000,
   *   placeholderHash: '1QcSHQRnh493V4dIh4eXh1h4kJUI',
   *   altText: 'Bob, smiling, outdoors', status: 'READY' }
   */
  Asset: a.customType({
    // ─── Identity ───
    mimeType: a.string(),
    fileName: a.string(), // Original filename with extension. Drives Content-Disposition on download
    fileSizeBytes: a.integer(),
    durationSeconds: a.integer(),
    checksum: a.string(),

    // ─── Storage keys: relative, never URLs ───
    uri: a.string(), // The served file. Read only when `variants` is empty
    originalUri: a.string(), // The untouched upload, kept so it can be re-processed. Images only today
    thumbnailUri: a.string(), // A separate small file, e.g. a video poster

    // ─── Delivery variants ───
    variants: a.ref('AssetVariant').array(),

    // ─── Dimensions and rendering ───
    width: a.integer(), // Intrinsic pixels. Lets a client reserve space before the image loads
    height: a.integer(),
    rotationDegrees: a.integer(), // 0 | 90 | 180 | 270, as the pipeline observed it
    placeholderHash: a.string(), // ThumbHash, decoded on the device. No network request

    focalX: a.float(), // Crop focal point, normalised 0–1 left to right. Absent means centre
    focalY: a.float(), // Normalised 0–1 top to bottom

    // ─── Display ───
    altText: a.string(),
    title: a.string(), // A human label, never a filename
    description: a.string(),
    sortOrder: a.integer(),

    // ─── Lifecycle ───
    status: a.ref('AssetStatus'),
    createdAt: a.datetime(),
  }),

  // ─────────────────────────────────────────────────────────────────────────────
  // Settings: written together from one screen
  // ─────────────────────────────────────────────────────────────────────────────

  /**
   * A member's notification settings. One boolean per kind in `spec-notifications.md`, plus one delivery channel.
   *
   * A null boolean means the kind is on. A custom type cannot hold defaults, so the absence of a value is the default.
   */
  NotificationPreferences: a.customType({
    agentRunsEnabled: a.boolean(),
    approvalsWaitingEnabled: a.boolean(),
    deliveryChannel: a.ref('NotificationDeliveryChannel'),
    newInquiriesEnabled: a.boolean(),
    tasksAssignedEnabled: a.boolean(),
    weeklyDigestEnabled: a.boolean(),
  }),

  /** SSO identity-provider details are not specified yet, so only the switch is stored. */
  OrganizationSecurityPolicy: a.customType({
    autoSignOutMinutes: a.integer(), // Inactive sessions end after this window
    singleSignOnEnabled: a.boolean(),
    twoFactorRequired: a.boolean(),
  }),

  /** One feature's access level inside an `OrganizationRole`. Each `RoleFeature` appears once per role. */
  RoleFeatureAccess: a.customType({
    feature: a.ref('RoleFeature'),
    level: a.ref('RoleAccessLevel'),
  }),

  // ─────────────────────────────────────────────────────────────────────────────
  // Onboarding
  // ─────────────────────────────────────────────────────────────────────────────

  OnboardingProgress: a.customType({
    completedAt: a.datetime(),
    furthestStep: a.ref('OnboardingStep'),
    lastSkippedAt: a.datetime(),
    startedAt: a.datetime(),
    status: a.ref('OnboardingStatus'),
  }),

  // ─────────────────────────────────────────────────────────────────────────────
  // Operation results
  // ─────────────────────────────────────────────────────────────────────────────

  CreateOrganizationResult: a.customType({
    organizationId: a.id().required(),
  }),

  CreateOrganizationRoleResult: a.customType({
    roleId: a.id().required(),
  }),

  /** `userCreated` is true only when this call wrote the `User` row: the client's first-sign-in signal. */
  EnsureUserRecordResult: a.customType({
    organizationId: a.id(), // Null when the user belongs to no organization
    userCreated: a.boolean(),
    userId: a.id(),
  }),

  /** `membershipStatus` is set by the actions that change a membership (`INVITE_MEMBER`, `TRANSFER_OWNERSHIP`). */
  ManageOrganizationResult: a.customType({
    action: a.ref('OrganizationAction').required(),
    membershipStatus: a.ref('OrganizationMembershipStatus'),
    organizationId: a.id().required(),
    outcome: a.ref('ActionOutcome').required(),
  }),

  ManageOrganizationMemberResult: a.customType({
    action: a.ref('OrganizationMemberAction').required(),
    membershipStatus: a.ref('OrganizationMembershipStatus'),
    organizationId: a.id().required(),
    outcome: a.ref('ActionOutcome').required(),
    roleId: a.id(),
    userId: a.id().required(),
  }),

  ManageOrganizationRoleResult: a.customType({
    action: a.ref('OrganizationRoleAction').required(),
    outcome: a.ref('ActionOutcome').required(),
    roleId: a.id().required(),
  }),

  RecordLegalAcceptanceResult: a.customType({
    documentType: a.ref('LegalDocumentType').required(),
    legalAcceptanceId: a.id().required(),
    version: a.string().required(),
  }),

  RecordLegalWithdrawalResult: a.customType({
    documentType: a.ref('LegalDocumentType').required(),
    legalAcceptanceId: a.id().required(),
    version: a.string().required(),
  }),

  UpdateOrganizationResult: a.customType({
    organizationId: a.id().required(),
    outcome: a.ref('ActionOutcome').required(),
  }),

  UpdateOrganizationRoleResult: a.customType({
    outcome: a.ref('ActionOutcome').required(),
    roleId: a.id().required(),
  }),

  /** The values after the call of every field `updateProfile` can write. */
  UpdateProfileResult: a.customType({
    fullName: a.string(),
    jobTitle: a.string(),
    notificationPreferences: a.ref('NotificationPreferences'),
    outcome: a.ref('ActionOutcome').required(),
    phoneNumber: a.string(),
    preferredLanguage: a.string(),
    profileImageKey: a.string(),
    themeMode: a.ref('ThemeMode'),
  }),

  // ─────────────────────────────────────────────────────────────────────────────
  // Views: what a member or admin reads, shaped for the screen
  // ─────────────────────────────────────────────────────────────────────────────

  /**
   * What the caller may do in an organization. `featureAccess`, `capabilities` and `approvalAbilities` are empty unless
   * `membershipStatus` is `ACTIVE`. The owner gets every feature at `EDIT` and every capability and approval ability.
   */
  OrganizationCallerAccess: a.customType({
    approvalAbilities: a.ref('ApprovalAbility').array(),
    authority: a.ref('OrganizationAuthority'),
    capabilities: a.ref('RoleCapability').array(),
    featureAccess: a.ref('RoleFeatureAccess').array(),
    membershipStatus: a.ref('OrganizationMembershipStatus'),
    roleBaseLevel: a.ref('RoleBaseLevel'),
    roleId: a.id(),
    roleName: a.string(),
  }),

  /**
   * One member of an organization. `email` is set for owners and admins only, who also see `INVITED`, `SUSPENDED`
   * and `REMOVED` members; other callers see `ACTIVE` members only.
   */
  OrganizationMemberView: a.customType({
    authority: a.ref('OrganizationAuthority'),
    email: a.string(),
    fullName: a.string(),
    jobTitle: a.string(),
    membershipStatus: a.ref('OrganizationMembershipStatus'),
    profileImage: a.ref('Asset'),
    roleId: a.id(),
    roleName: a.string(),
    userId: a.id(),
  }),

  /** One role of an organization, with how many active members hold it. */
  OrganizationRoleView: a.customType({
    approvalAbilities: a.ref('ApprovalAbility').array(),
    baseLevel: a.ref('RoleBaseLevel'),
    capabilities: a.ref('RoleCapability').array(),
    createdAt: a.datetime(),
    defaultRoleKey: a.string(),
    featureAccess: a.ref('RoleFeatureAccess').array(),
    id: a.id(),
    memberCount: a.integer(),
    name: a.string(),
    organizationId: a.id(),
    updatedAt: a.datetime(),
  }),

  /**
   * An organization as the caller may see it. Onboarding progress, data residency and the fields a feature adds are
   * set for owners and admins only; other callers get null.
   */
  OrganizationView: a.customType({
    callerAccess: a.ref('OrganizationCallerAccess'),
    dataResidencyRegion: a.string(),
    logo: a.ref('Asset'),
    name: a.string(),
    onboardingProgress: a.ref('OnboardingProgress'),
    organizationId: a.id(),
    ownerFullName: a.string(),
    // Prep for the future: the client acts on the policy. Two-factor and auto sign-out are not enforced server-side.
    securityPolicy: a.ref('OrganizationSecurityPolicy'),
    status: a.ref('OrganizationStatus'),
    websiteUrl: a.string(),
  }),
}
