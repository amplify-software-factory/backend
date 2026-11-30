/**
 * Wiring for the organization writer: organizations, roles, memberships, the tables of the features an organization owns, the
 * invited member's `User` row and `User.organizationId`, the audit trail, and the Cognito calls that move a member's
 * account.
 *
 * ─── Least privilege ───
 *
 * | Resource | Granted | Why not more |
 * |---|---|---|
 * | `Organization` | read, `PutItem`, `UpdateItem` | `PutItem` creates the organization inside `createOrganization`'s transaction. `UpdateItem` covers its fields, status and ownership |
 * | `OrganizationRole` | read, `PutItem`, `UpdateItem`, `DeleteItem` | The grid. Delete is a hard delete on a business row |
 * | `OrganizationMembership` | read, `PutItem`, `UpdateItem` | Invites, role changes, suspensions, removals. Membership rows are never deleted |
 * | `User` | read, `PutItem`, `UpdateItem` on `organizationId` only | Reads names and emails for the member list. `PutItem` only for an invitee's own row. `UpdateItem` is held to the `id` and `organizationId` attributes by an IAM condition |
 * | `AuditLog` | `PutItem` | One append-only entry per act |
 * | Cognito user pool | `AdminCreateUser`, `AdminGetUser`, `AdminEnableUser`, `AdminDisableUser`, `AdminSetUserPassword`, `AdminUserGlobalSignOut`, on this pool's ARN | The member lifecycle, and nothing else |
 *
 * `Query` on the secondary indexes is granted separately: `grantReadData` covers the table, not its indexes.
 *
 * WARNING: keep the `User` update held to `organizationId`. An organization writer that could edit any `User`
 * attribute could rewrite a person's profile. Only `manage-account` changes a user's own fields.
 */

import type { ITable } from 'aws-cdk-lib/aws-dynamodb'
import { Policy, PolicyStatement } from 'aws-cdk-lib/aws-iam'
import type { IFunction } from 'aws-cdk-lib/aws-lambda'
import { asConfigurableFunction } from './as-configurable-function'
import { ENVIRONMENT } from './deploy-env'
import { grantIndexQuery } from './grant-index-query'

interface SetupManageOrganizationProps {
  /** Appended to by every act, alone or inside a transaction. Never read. */
  readonly auditLogTable: ITable
  /** The pool whose member accounts this function creates, enables, disables and resets. */
  readonly cognitoUserPoolArn: string
  readonly cognitoUserPoolId: string
  /** The organization writer, as `backend.manageOrganization.resources.lambda`. */
  readonly manageOrganizationFunction: IFunction
  /** Membership rows. `OrganizationIdIndex` is queried. */
  readonly organizationMembershipTable: ITable
  /** Role rows. `OrganizationIdIndex` is queried. */
  readonly organizationRoleTable: ITable
  readonly organizationTable: ITable
  /** Read for member names, photos and emails. `PutItem` for an invitee's row, `UpdateItem` for `organizationId`. */
  readonly userTable: ITable
}

/** Give the organization writer its names, its narrow grants, and the Cognito actions it needs. */
export function setupManageOrganization(props: SetupManageOrganizationProps): void {
  const { manageOrganizationFunction, userTable, cognitoUserPoolArn } = props
  const configurableFunction = asConfigurableFunction(manageOrganizationFunction)

  setManageOrganizationEnvironment(configurableFunction, props)
  grantTableAccess(props)
  attachRolePolicies(manageOrganizationFunction, userTable.tableArn, cognitoUserPoolArn)
}

function setManageOrganizationEnvironment(
  configurableFunction: ReturnType<typeof asConfigurableFunction>,
  {
    auditLogTable,
    cognitoUserPoolId,
    organizationMembershipTable,
    organizationRoleTable,
    organizationTable,
    userTable,
  }: SetupManageOrganizationProps,
): void {
  configurableFunction.addEnvironment('AUDIT_LOG_TABLE_NAME', auditLogTable.tableName)
  configurableFunction.addEnvironment('COGNITO_USER_POOL_ID', cognitoUserPoolId)
  configurableFunction.addEnvironment('ENVIRONMENT', ENVIRONMENT)
  configurableFunction.addEnvironment(
    'ORGANIZATION_MEMBERSHIP_TABLE_NAME',
    organizationMembershipTable.tableName,
  )
  configurableFunction.addEnvironment(
    'ORGANIZATION_ROLE_TABLE_NAME',
    organizationRoleTable.tableName,
  )
  configurableFunction.addEnvironment('ORGANIZATION_TABLE_NAME', organizationTable.tableName)
  configurableFunction.addEnvironment('USER_TABLE_NAME', userTable.tableName)
}

function grantTableAccess({
  auditLogTable,
  manageOrganizationFunction,
  organizationMembershipTable,
  organizationRoleTable,
  organizationTable,
  userTable,
}: SetupManageOrganizationProps): void {
  organizationTable.grantReadData(manageOrganizationFunction)
  organizationTable.grant(manageOrganizationFunction, 'dynamodb:PutItem', 'dynamodb:UpdateItem')

  organizationMembershipTable.grantReadData(manageOrganizationFunction)
  organizationMembershipTable.grant(
    manageOrganizationFunction,
    'dynamodb:PutItem',
    'dynamodb:UpdateItem',
  )
  grantIndexQuery({ fn: manageOrganizationFunction, tables: [organizationMembershipTable] })

  organizationRoleTable.grantReadData(manageOrganizationFunction)
  organizationRoleTable.grant(
    manageOrganizationFunction,
    'dynamodb:DeleteItem',
    'dynamodb:PutItem',
    'dynamodb:UpdateItem',
  )
  grantIndexQuery({ fn: manageOrganizationFunction, tables: [organizationRoleTable] })

  userTable.grantReadData(manageOrganizationFunction)
  userTable.grant(manageOrganizationFunction, 'dynamodb:PutItem')

  auditLogTable.grant(manageOrganizationFunction, 'dynamodb:PutItem')
}

function attachRolePolicies(
  manageOrganizationFunction: IFunction,
  userTableArn: string,
  cognitoUserPoolArn: string,
): void {
  const { role } = manageOrganizationFunction
  if (!role) {
    throw new Error('manage-organization has no execution role to attach the Cognito policy to')
  }
  new Policy(manageOrganizationFunction, 'UserOrganizationIdPolicy', {
    statements: [
      new PolicyStatement({
        actions: ['dynamodb:UpdateItem'],
        conditions: {
          'ForAllValues:StringEquals': { 'dynamodb:Attributes': ['id', 'organizationId'] },
        },
        resources: [userTableArn],
      }),
    ],
  }).attachToRole(role)
  new Policy(manageOrganizationFunction, 'CognitoMemberAccountPolicy', {
    statements: [
      new PolicyStatement({
        actions: [
          'cognito-idp:AdminCreateUser',
          'cognito-idp:AdminDisableUser',
          'cognito-idp:AdminEnableUser',
          'cognito-idp:AdminGetUser',
          'cognito-idp:AdminSetUserPassword',
          'cognito-idp:AdminUserGlobalSignOut',
        ],
        resources: [cognitoUserPoolArn],
      }),
    ],
  }).attachToRole(role)
}
