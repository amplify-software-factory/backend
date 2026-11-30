/**
 * Organization operations: organizations, their members and roles.
 *
 * Every one runs in `functions/manage-organization`, which decides the caller's authority (`organization-access.ts`)
 * because the schema cannot tell an owner from an admin. A caller with no live membership in the named organization
 * gets `ORGANIZATION_NOT_FOUND`, the same as for an organization that does not exist.
 */
import { a } from '@aws-amplify/backend'
import { invokeLambda } from '../invoke-lambda'

export const organizationOperations = {
  /**
   * Create an organization with the caller as its owner. Refused when the caller already belongs to one. `name` is
   * optional because onboarding requires nothing: an organization created without one reads back with a null `name`
   * until `updateOrganization` sets it. When the edge reports the caller's country, it becomes the organization's
   * `origin` with source `IP_LOCATION`.
   */
  createOrganization: a
    .mutation()
    .arguments({ name: a.string(), websiteUrl: a.string() })
    .returns(a.ref('CreateOrganizationResult'))
    .handler(invokeLambda('manageOrganization'))
    .authorization((allow) => [allow.authenticated()]),

  /**
   * Edit an organization's fields. Owner or admin. An omitted or null argument is unchanged. An empty value clears:
   * `websiteUrl: ""`, `autoSignOutMinutes: 0`. A field with no empty value clears with a `clear…` flag; a flag together
   * with a value for the same field is refused with `ARGUMENT_INVALID`.
   *
   * A call that carries `onboardingStep` is an onboarding save: it starts or resumes onboarding and records the
   * furthest step.
   */
  updateOrganization: a
    .mutation()
    .arguments({
      autoSignOutMinutes: a.integer(),
      dataResidencyRegion: a.string(),
      logoKey: a.string(),
      name: a.string(),
      onboardingStep: a.ref('OnboardingStep'),
      organizationId: a.id().required(),
      singleSignOnEnabled: a.boolean(),
      twoFactorRequired: a.boolean(),
      websiteUrl: a.string(),
    })
    .returns(a.ref('UpdateOrganizationResult'))
    .handler(invokeLambda('manageOrganization'))
    .authorization((allow) => [allow.authenticated()]),

  /**
   * Act on an organization. Owner only for `TRANSFER_OWNERSHIP`, `DEACTIVATE`, `REACTIVATE` and `DELETE`; owner or
   * admin for the rest. Each action accepts only its own arguments.
   */
  manageOrganization: a
    .mutation()
    .arguments({
      action: a.ref('OrganizationAction').required(),
      email: a.string(),
      fullName: a.string(),
      newOwnerUserId: a.id(),
      organizationId: a.id().required(),
      roleId: a.id(),
    })
    .returns(a.ref('ManageOrganizationResult'))
    .handler(invokeLambda('manageOrganization'))
    .authorization((allow) => [allow.authenticated()]),

  /** Act on one member. Owner or admin; the owner is never the target. */
  manageOrganizationMember: a
    .mutation()
    .arguments({
      action: a.ref('OrganizationMemberAction').required(),
      organizationId: a.id().required(),
      roleId: a.id(),
      userId: a.id().required(),
    })
    .returns(a.ref('ManageOrganizationMemberResult'))
    .handler(invokeLambda('manageOrganization'))
    .authorization((allow) => [allow.authenticated()]),

  /** Owner or admin. `featureAccess` lists every `RoleFeature` exactly once. */
  createOrganizationRole: a
    .mutation()
    .arguments({
      approvalAbilities: a.ref('ApprovalAbility').array(),
      baseLevel: a.ref('RoleBaseLevel').required(),
      capabilities: a.ref('RoleCapability').array(),
      featureAccess: a.ref('RoleFeatureAccess').array().required(),
      name: a.string().required(),
      organizationId: a.id().required(),
    })
    .returns(a.ref('CreateOrganizationRoleResult'))
    .handler(invokeLambda('manageOrganization'))
    .authorization((allow) => [allow.authenticated()]),

  /** Owner or admin of the role's organization. An omitted argument is unchanged. */
  updateOrganizationRole: a
    .mutation()
    .arguments({
      approvalAbilities: a.ref('ApprovalAbility').array(),
      baseLevel: a.ref('RoleBaseLevel'),
      capabilities: a.ref('RoleCapability').array(),
      featureAccess: a.ref('RoleFeatureAccess').array(),
      name: a.string(),
      roleId: a.id().required(),
    })
    .returns(a.ref('UpdateOrganizationRoleResult'))
    .handler(invokeLambda('manageOrganization'))
    .authorization((allow) => [allow.authenticated()]),

  /** Owner or admin of the role's organization. A role still held by a member cannot be deleted. */
  manageOrganizationRole: a
    .mutation()
    .arguments({
      action: a.ref('OrganizationRoleAction').required(),
      roleId: a.id().required(),
    })
    .returns(a.ref('ManageOrganizationRoleResult'))
    .handler(invokeLambda('manageOrganization'))
    .authorization((allow) => [allow.authenticated()]),

  /**
   * An organization and what the caller may do in it. `organizationId` omitted means the caller's own. Null when the
   * caller belongs to no organization.
   */
  readOrganization: a
    .query()
    .arguments({ organizationId: a.id() })
    .returns(a.ref('OrganizationView'))
    .handler(invokeLambda('manageOrganization'))
    .authorization((allow) => [allow.authenticated()]),

  /** Any active member. Owners and admins also get members who are not `ACTIVE`, and every email. */
  listOrganizationMembers: a
    .query()
    .arguments({ organizationId: a.id().required() })
    .returns(a.ref('OrganizationMemberView').array())
    .handler(invokeLambda('manageOrganization'))
    .authorization((allow) => [allow.authenticated()]),

  /** The roles with their member counts. Owner or admin. */
  listOrganizationRoles: a
    .query()
    .arguments({ organizationId: a.id().required() })
    .returns(a.ref('OrganizationRoleView').array())
    .handler(invokeLambda('manageOrganization'))
    .authorization((allow) => [allow.authenticated()]),
}
