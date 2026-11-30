/**
 * Organization models: the client company, its roles, and one membership per person in it.
 *
 * WARNING: no client writes to any of them, and only staff read them directly. A model rule cannot say "members of
 * this organization", so every member-facing read and every write goes through `manage-organization`, which checks the
 * caller's authority.
 *
 * Staff get a row by id. There is no generated list: it would be a table scan, and the lists members see come from
 * Lambda reads by organization (`listOrganizationRoles` would otherwise collide with the generated one). Every index
 * declares `.queryField(null)` for the same reason: Lambdas query it directly.
 */

import { a } from '@aws-amplify/backend'
import { STAFF_READERS } from '../staff-audiences'

export const organizationModels = {
  /**
   * Organization: the client company that owns its members' work. `ownerUserId` is the one source of ownership.
   *
   * Every change is also an `AuditLog` entry.
   */
  Organization: a
    .model({
      id: a.id(),
      ownerUserId: a.id(),

      name: a.string(),
      logo: a.ref('Asset'),
      websiteUrl: a.string(),
      status: a.ref('OrganizationStatus'),
      securityPolicy: a.ref('OrganizationSecurityPolicy'),
      // The list of regions is an open question in the spec, so this is free text.
      dataResidencyRegion: a.string(),

      onboardingProgress: a.ref('OnboardingProgress'),

      createdAt: a.datetime(),
      updatedAt: a.datetime(),
    })
    .disableOperations(['create', 'update', 'delete', 'list'])
    .authorization((allow) => [allow.groups(STAFF_READERS).to(['read'])]),

  /**
   * OrganizationRole: a named bundle of feature access, capabilities and approval abilities. Every membership holds
   * exactly one, the owner's included.
   *
   * Invariants, enforced by the write path:
   * - Each `RoleFeature` appears once in `featureAccess`.
   * - `defaultRoleKey` is set on the default roles and null on custom ones, so a renamed default role stays
   * - An organization always keeps at least one role with `baseLevel` `ADMIN`.
   *
   * Every change is also an `AuditLog` entry.
   *
   * @index OrganizationIdIndex: `organizationId` + `createdAt`. The role list on the Roles & access levels screen.
   */
  OrganizationRole: a
    .model({
      id: a.id(),
      organizationId: a.id(),

      name: a.string(),
      defaultRoleKey: a.string(),
      baseLevel: a.ref('RoleBaseLevel'),
      featureAccess: a.ref('RoleFeatureAccess').array(),
      capabilities: a.ref('RoleCapability').array(),
      approvalAbilities: a.ref('ApprovalAbility').array(),

      createdAt: a.datetime(),
      updatedAt: a.datetime(),
    })
    .secondaryIndexes((index) => [
      index('organizationId').sortKeys(['createdAt']).name('OrganizationIdIndex').queryField(null),
    ])
    .disableOperations(['create', 'update', 'delete', 'list'])
    .authorization((allow) => [allow.groups(STAFF_READERS).to(['read'])]),

  /**
   * OrganizationMembership: one person's place in one organization, with its own lifecycle.
   *
   * `id` is `${organizationId}#${userId}`, so a duplicate create fails the implicit `attribute_not_exists(id)`
   * condition. A removed member's row stays, so the UI can show *Former member*; re-inviting the person reuses it.
   *
   * Invariants, enforced by the write path:
   * - A person has at most one membership that is not `REMOVED`, across all organizations. `User.organizationId`
   * - Removing a member never deletes their `User` row, tasks, comments or approvals.
   *
   * @index OrganizationIdIndex: `organizationId` + `createdAt`. The member list, and the bulk end of memberships when
   */
  OrganizationMembership: a
    .model({
      id: a.id(),
      organizationId: a.id(),
      userId: a.id(),

      roleId: a.id(),
      status: a.ref('OrganizationMembershipStatus'),

      invitedByUserId: a.id(),
      invitedAt: a.datetime(),
      removedAt: a.datetime(),

      createdAt: a.datetime(),
      updatedAt: a.datetime(),
    })
    .secondaryIndexes((index) => [
      index('organizationId').sortKeys(['createdAt']).name('OrganizationIdIndex').queryField(null),
    ])
    .disableOperations(['create', 'update', 'delete', 'list'])
    .authorization((allow) => [allow.groups(STAFF_READERS).to(['read'])]),
}
