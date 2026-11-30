import { ONBOARDING_STEPS } from '../../../amplify/data/enum-values'
import { DEFAULT_ROLES } from '../../../amplify/functions/manage-organization/default-roles'
import type { Human } from '../kit/actors.mts'
import { check, checkError, dataOf } from '../kit/checks.mts'
import { buildFeatureAccess, createOrganizationFor, listRoles } from '../kit/organizations.mts'
import { defineSuite, type SuiteContext } from '../kit/suite.mts'

const READ_ORGANIZATION = `query ($organizationId: ID) {
  readOrganization(organizationId: $organizationId) {
    callerAccess { authority capabilities featureAccess { feature level } membershipStatus roleName }
    onboardingProgress { furthestStep status }
    organizationId
    securityPolicy { autoSignOutMinutes singleSignOnEnabled twoFactorRequired }
    status
  }
}`

const UPDATE_ORGANIZATION = `mutation (
  $autoSignOutMinutes: Int
  $onboardingStep: OnboardingStep
  $organizationId: ID!
  $singleSignOnEnabled: Boolean
  $twoFactorRequired: Boolean
  $websiteUrl: String
) {
  updateOrganization(
    autoSignOutMinutes: $autoSignOutMinutes
    onboardingStep: $onboardingStep
    organizationId: $organizationId
    singleSignOnEnabled: $singleSignOnEnabled
    twoFactorRequired: $twoFactorRequired
    websiteUrl: $websiteUrl
  ) { organizationId outcome }
}`

const MANAGE_ORGANIZATION = `mutation ($action: OrganizationAction!, $organizationId: ID!) {
  manageOrganization(action: $action, organizationId: $organizationId) { action organizationId outcome }
}`

interface OrganizationView {
  callerAccess: {
    authority: string | null
    capabilities: string[]
    featureAccess: { level: string }[]
    membershipStatus: string
    roleName: string | null
  }
  onboardingProgress: { furthestStep: string | null; status: string } | null
  organizationId: string
  securityPolicy: { autoSignOutMinutes: number | null; twoFactorRequired: boolean } | null
  status: string
}

interface Organization {
  id: string
  owner: Human
}

const [FIRST_ONBOARDING_STEP] = ONBOARDING_STEPS

const ONBOARDING_ANSWERS = {
  onboardingStep: FIRST_ONBOARDING_STEP,
  websiteUrl: 'https://smoke.example.com',
}

async function openOrganization(context: SuiteContext): Promise<Organization | null> {
  const owner = await context.createHuman('organization-owner')
  const id = await createOrganizationFor(context, owner, 'Smoke Organization')
  return id ? { id, owner } : null
}

async function readView(
  context: SuiteContext,
  organization: Organization,
  label: string,
): Promise<OrganizationView | null> {
  const result = dataOf(
    label,
    await context.gql<{ readOrganization: OrganizationView | null }>(
      organization.owner.jwt,
      READ_ORGANIZATION,
      {},
    ),
  )
  return result?.readOrganization ?? null
}

function manage(
  context: SuiteContext,
  organization: Organization,
  variables: Record<string, unknown>,
) {
  return context.gql<{ manageOrganization: { outcome: string } }>(
    organization.owner.jwt,
    MANAGE_ORGANIZATION,
    { organizationId: organization.id, ...variables },
  )
}

function update(
  context: SuiteContext,
  organization: Organization,
  variables: Record<string, unknown>,
) {
  return context.gql<{ updateOrganization: { outcome: string } }>(
    organization.owner.jwt,
    UPDATE_ORGANIZATION,
    { organizationId: organization.id, ...variables },
  )
}

async function checkFirstView(context: SuiteContext, organization: Organization): Promise<void> {
  checkError(
    'a second createOrganization by the same owner',
    await context.gql(
      organization.owner.jwt,
      'mutation { createOrganization(name: "Second") { organizationId } }',
    ),
    'USER_ALREADY_IN_ORGANIZATION',
    'CONFLICT',
  )
  const created = await readView(context, organization, 'readOrganization, own')
  check(
    "readOrganization with no id reads the caller's own: OWNER on the Admin role with every grant",
    created?.organizationId === organization.id &&
      created.callerAccess.authority === 'OWNER' &&
      created.callerAccess.roleName === 'Admin' &&
      created.callerAccess.capabilities.includes('BUY_CREDITS') &&
      created.callerAccess.featureAccess.every((grant) => grant.level === 'EDIT') &&
      created.onboardingProgress?.status === 'NOT_STARTED',
    created,
  )
}

async function saveOnboarding(context: SuiteContext, organization: Organization): Promise<void> {
  const saved = dataOf(
    'updateOrganization, onboarding save',
    await update(context, organization, ONBOARDING_ANSWERS),
  )
  check(
    'an onboarding save writes its answers and the step',
    saved?.updateOrganization.outcome === 'APPLIED',
    saved,
  )
  const resaved = dataOf(
    'updateOrganization, same answers',
    await update(context, organization, ONBOARDING_ANSWERS),
  )
  check(
    'the same onboarding answers again are UNCHANGED',
    resaved?.updateOrganization.outcome === 'UNCHANGED',
    resaved,
  )
  checkError(
    'updateOrganization turning on single sign-on',
    await update(context, organization, { singleSignOnEnabled: true }),
    'ORGANIZATION_SINGLE_SIGN_ON_NOT_AVAILABLE',
    'CONFLICT',
  )
  checkError(
    'updateOrganization with a website that is not http or https',
    await update(context, organization, { websiteUrl: 'ftp://smoke.example.com' }),
    'ORGANIZATION_WEBSITE_URL_INVALID',
    'INVALID_ARGUMENT',
  )
  dataOf(
    'updateOrganization, security policy',
    await update(context, organization, { autoSignOutMinutes: 30, twoFactorRequired: true }),
  )
  const secured = await readView(
    context,
    organization,
    'readOrganization after the security policy',
  )
  check(
    'the security policy is stored, and the unset onboarding answers are left as they were',
    secured?.securityPolicy?.twoFactorRequired === true &&
      secured.securityPolicy.autoSignOutMinutes === 30 &&
      secured.onboardingProgress?.status === 'IN_PROGRESS' &&
      secured.onboardingProgress.furthestStep === FIRST_ONBOARDING_STEP,
    secured,
  )
}

/** A read after the onboarding save returns the step in progress. */
async function checkOnboardingRead(
  context: SuiteContext,
  organization: Organization,
): Promise<void> {
  const saved = await readView(context, organization, 'readOrganization after the onboarding save')
  check(
    'readOrganization returns the saved step in progress',
    saved?.onboardingProgress?.status === 'IN_PROGRESS' &&
      saved.onboardingProgress.furthestStep === FIRST_ONBOARDING_STEP,
    saved,
  )
}

async function createCustomRole(
  context: SuiteContext,
  organization: Organization,
): Promise<string | undefined> {
  const roleCreated = dataOf(
    'createOrganizationRole',
    await context.gql<{ createOrganizationRole: { roleId: string } }>(
      organization.owner.jwt,
      `mutation ($featureAccess: [RoleFeatureAccessInput]!, $organizationId: ID!) {
          createOrganizationRole(
            baseLevel: STANDARD
            capabilities: [BUY_CREDITS]
            featureAccess: $featureAccess
            name: "Smoke Sales"
            organizationId: $organizationId
          ) { roleId }
        }`,
      { featureAccess: buildFeatureAccess('VIEW'), organizationId: organization.id },
    ),
  )
  return roleCreated?.createOrganizationRole.roleId
}

function renameRole(
  context: SuiteContext,
  organization: Organization,
  roleId: string | undefined,
  name: string,
) {
  return context.gql<{ updateOrganizationRole: { outcome: string } }>(
    organization.owner.jwt,
    'mutation ($name: String, $roleId: ID!) { updateOrganizationRole(name: $name, roleId: $roleId) { outcome roleId } }',
    { name, roleId },
  )
}

async function renameCustomRole(
  context: SuiteContext,
  organization: Organization,
  roleId: string | undefined,
): Promise<void> {
  check(
    'updateOrganizationRole renames the role',
    dataOf('rename', await renameRole(context, organization, roleId, 'Smoke Sales 2'))
      ?.updateOrganizationRole.outcome === 'APPLIED',
  )
  check(
    'the same name again is UNCHANGED',
    dataOf('rename again', await renameRole(context, organization, roleId, 'Smoke Sales 2'))
      ?.updateOrganizationRole.outcome === 'UNCHANGED',
  )
}

async function checkDefaultRoles(context: SuiteContext, organization: Organization): Promise<void> {
  const roles = await listRoles(context, organization.owner, organization.id)
  const adminRole = roles.find((role) => role.defaultRoleKey === 'ADMIN')
  check(
    'listOrganizationRoles has the default roles plus the custom one, the owner counted on Admin',
    roles.length === DEFAULT_ROLES.length + 1 && adminRole?.memberCount === 1,
    roles,
  )
  checkError(
    'deleting the Admin default role',
    await context.gql(
      organization.owner.jwt,
      'mutation ($roleId: ID!) { manageOrganizationRole(action: DELETE, roleId: $roleId) { outcome } }',
      {
        roleId: adminRole?.id,
      },
    ),
    'ORGANIZATION_ROLE_PROTECTED',
    'PERMISSION_DENIED',
  )
}

async function deleteCustomRole(
  context: SuiteContext,
  organization: Organization,
  roleId: string | undefined,
): Promise<void> {
  const deleted = dataOf(
    'manageOrganizationRole DELETE',
    await context.gql<{ manageOrganizationRole: { action: string; outcome: string } }>(
      organization.owner.jwt,
      'mutation ($roleId: ID!) { manageOrganizationRole(action: DELETE, roleId: $roleId) { action outcome roleId } }',
      { roleId },
    ),
  )
  check(
    'an unused custom role is deleted',
    deleted?.manageOrganizationRole.outcome === 'APPLIED',
    deleted,
  )
}

async function completeOnboarding(
  context: SuiteContext,
  organization: Organization,
): Promise<void> {
  check(
    'SKIP_ONBOARDING',
    dataOf('SKIP_ONBOARDING', await manage(context, organization, { action: 'SKIP_ONBOARDING' }))
      ?.manageOrganization.outcome === 'APPLIED',
  )
  check(
    'COMPLETE_ONBOARDING',
    dataOf(
      'COMPLETE_ONBOARDING',
      await manage(context, organization, { action: 'COMPLETE_ONBOARDING' }),
    )?.manageOrganization.outcome === 'APPLIED',
  )
  check(
    'onboarding is COMPLETED',
    (await readView(context, organization, 'readOrganization after completion'))?.onboardingProgress
      ?.status === 'COMPLETED',
  )
}

async function deactivateAndDelete(
  context: SuiteContext,
  organization: Organization,
): Promise<void> {
  check(
    'DEACTIVATE',
    dataOf('DEACTIVATE', await manage(context, organization, { action: 'DEACTIVATE' }))
      ?.manageOrganization.outcome === 'APPLIED',
  )
  checkError(
    'updateOrganization on a deactivated organization',
    await update(context, organization, { websiteUrl: 'https://smoke.example.org' }),
    'ORGANIZATION_NOT_ACTIVE',
    'CONFLICT',
  )
  check(
    'REACTIVATE',
    dataOf('REACTIVATE', await manage(context, organization, { action: 'REACTIVATE' }))
      ?.manageOrganization.outcome === 'APPLIED',
  )
  check(
    'DELETE',
    dataOf('DELETE', await manage(context, organization, { action: 'DELETE' }))?.manageOrganization
      .outcome === 'APPLIED',
  )
  check(
    'after DELETE the owner belongs to no organization',
    (await readView(context, organization, 'readOrganization after DELETE')) === null,
  )
}

export const suite = defineSuite({
  name: 'organization',
  run: async (context) => {
    const organization = await openOrganization(context)
    if (!organization) {
      return
    }
    await checkFirstView(context, organization)
    await saveOnboarding(context, organization)
    await checkOnboardingRead(context, organization)
    const roleId = await createCustomRole(context, organization)
    await renameCustomRole(context, organization, roleId)
    await checkDefaultRoles(context, organization)
    await deleteCustomRole(context, organization, roleId)
    await completeOnboarding(context, organization)
    await deactivateAndDelete(context, organization)
    const recreated = await createOrganizationFor(
      context,
      organization.owner,
      'Smoke Organization Again',
    )
    check(
      'the former owner may create a new organization',
      recreated !== null && recreated !== organization.id,
    )
  },
})
