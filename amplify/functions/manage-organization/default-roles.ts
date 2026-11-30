/**
 * The roles every new organization starts with, from the two tables in `spec-organization-and-roles.md`
 * ("Default roles"): one grid, one set of approval abilities and one set of capabilities per role. A feature with its
 * own pages adds its levels and approvals to these roles, and roles of its own, from its `*-default-roles.ts`.
 *
 * The base level is not in the spec. `ADMIN` for Admin and `MANAGER` for Manager are given; Viewer is `RESTRICTED`
 * and the others `STANDARD`. The spec does not say what a base level controls beyond authority, so these are labels
 * until it does.
 *
 * The owner holds the Admin role and sits above it: owner authority comes from `Organization.ownerUserId`.
 */
import {
  type ApprovalAbility,
  ROLE_FEATURES,
  type RoleAccessLevel,
  type RoleBaseLevel,
  type RoleCapability,
  type RoleFeature,
} from '../../data/enum-values'
import type { RoleFeatureGrant } from './role-policy'

/** A default role as written: a level for every feature, by name. */
interface DefaultRoleSpec {
  approvalAbilities: readonly ApprovalAbility[]
  baseLevel: RoleBaseLevel
  capabilities: readonly RoleCapability[]
  defaultRoleKey: string
  featureLevels: Record<RoleFeature, RoleAccessLevel>
  name: string
}
export interface DefaultRole extends Omit<DefaultRoleSpec, 'featureLevels'> {
  featureAccess: readonly RoleFeatureGrant[]
}
/** The default role every owner holds, and the one that can never be deleted or lose its `ADMIN` base level. */
export const ADMIN_DEFAULT_ROLE_KEY = 'ADMIN'
const ROLE_SPECS: readonly DefaultRoleSpec[] = [
  {
    approvalAbilities: ['MANAGE_MEMBERS'],
    baseLevel: 'ADMIN',
    capabilities: ['BUY_CREDITS'],
    defaultRoleKey: ADMIN_DEFAULT_ROLE_KEY,
    featureLevels: {
      BILLING_AND_PLANS: 'EDIT',
      TEAM_AND_ACCESS: 'EDIT',
    },
    name: 'Admin',
  },
  {
    approvalAbilities: [],
    baseLevel: 'MANAGER',
    capabilities: ['BUY_CREDITS'],
    defaultRoleKey: 'MANAGER',
    featureLevels: {
      BILLING_AND_PLANS: 'VIEW',
      TEAM_AND_ACCESS: 'VIEW',
    },
    name: 'Manager',
  },
  {
    approvalAbilities: [],
    baseLevel: 'RESTRICTED',
    capabilities: [],
    defaultRoleKey: 'VIEWER',
    featureLevels: {
      BILLING_AND_PLANS: 'NO_ACCESS',
      TEAM_AND_ACCESS: 'NO_ACCESS',
    },
    name: 'Viewer',
  },
]
/** The grid in `ROLE_FEATURES` order, the order every stored grid keeps. */
function buildFeatureAccess(levels: Record<RoleFeature, RoleAccessLevel>): RoleFeatureGrant[] {
  return ROLE_FEATURES.map((feature) => ({ feature, level: levels[feature] }))
}
export const DEFAULT_ROLES: readonly DefaultRole[] = ROLE_SPECS.map(
  ({ featureLevels, ...role }) => ({
    ...role,
    featureAccess: buildFeatureAccess(featureLevels),
  }),
)
