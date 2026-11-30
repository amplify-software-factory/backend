/**
 * Wiring for the only creator of a `User` row and its federated `AuthIdentity` rows, and the one place an invitation
 * becomes active.
 *
 * `PutItem` on the two creation tables and on `AuditLog` (the acceptance entry). `GetItem` on `User` for its
 * `organizationId`, then `GetItem` and `UpdateItem` on that one membership to activate an invitation.
 *
 * WARNING: do not add a `postConfirmation` trigger that points here. A trigger would put these table grants on an
 * auth→data edge, and CloudFormation refuses that shape. The row is created by a client-invoked
 * AppSync mutation instead, so every grant stays inside the data stack.
 *
 */

import type { ITable } from 'aws-cdk-lib/aws-dynamodb'
import { Policy, PolicyStatement } from 'aws-cdk-lib/aws-iam'
import type { IFunction } from 'aws-cdk-lib/aws-lambda'
import { asConfigurableFunction } from './as-configurable-function'
import { ENVIRONMENT } from './deploy-env'

interface SetupEnsureUserRecordProps {
  /** One row per federated provider subject. Absent for a native sign-up. */
  /** Appended to when an invitation is accepted, in the same transaction as the activation. */
  readonly auditLogTable: ITable
  readonly authIdentityTable: ITable
  readonly cognitoUserPoolArn: string
  readonly cognitoUserPoolId: string
  /** The creator, as `backend.ensureUserRecord.resources.lambda`. */
  readonly ensureUserRecordFunction: IFunction
  /** Read by key on activation, and updated once to move an invitation to `ACTIVE`. */
  readonly organizationMembershipTable: ITable
  readonly organizationTable: ITable
  readonly userTable: ITable
}

/** Give the creator its table names and the verbs it needs on each. */
export function setupEnsureUserRecord({
  auditLogTable,
  authIdentityTable,
  cognitoUserPoolArn,
  cognitoUserPoolId,
  ensureUserRecordFunction,
  organizationMembershipTable,
  organizationTable,
  userTable,
}: SetupEnsureUserRecordProps): void {
  const configurableFunction = asConfigurableFunction(ensureUserRecordFunction)

  configurableFunction.addEnvironment('AUDIT_LOG_TABLE_NAME', auditLogTable.tableName)
  configurableFunction.addEnvironment('AUTH_IDENTITY_TABLE_NAME', authIdentityTable.tableName)
  configurableFunction.addEnvironment('COGNITO_USER_POOL_ID', cognitoUserPoolId)
  configurableFunction.addEnvironment('ENVIRONMENT', ENVIRONMENT)
  configurableFunction.addEnvironment(
    'ORGANIZATION_MEMBERSHIP_TABLE_NAME',
    organizationMembershipTable.tableName,
  )
  configurableFunction.addEnvironment('ORGANIZATION_TABLE_NAME', organizationTable.tableName)
  configurableFunction.addEnvironment('USER_TABLE_NAME', userTable.tableName)

  userTable.grant(ensureUserRecordFunction, 'dynamodb:GetItem', 'dynamodb:PutItem')
  authIdentityTable.grant(ensureUserRecordFunction, 'dynamodb:PutItem')
  auditLogTable.grant(ensureUserRecordFunction, 'dynamodb:PutItem')
  organizationTable.grant(ensureUserRecordFunction, 'dynamodb:GetItem')
  organizationMembershipTable.grant(
    ensureUserRecordFunction,
    'dynamodb:GetItem',
    'dynamodb:UpdateItem',
  )
  const { role } = ensureUserRecordFunction
  if (!role) {
    throw new Error('ensure-user-record has no execution role to attach its policies to')
  }
  // Filling a missing email is the one update this function makes to `User`; no other attribute is writable.
  new Policy(ensureUserRecordFunction, 'UserEmailFillPolicy', {
    statements: [
      new PolicyStatement({
        actions: ['dynamodb:UpdateItem'],
        conditions: {
          'ForAllValues:StringEquals': { 'dynamodb:Attributes': ['email', 'id', 'updatedAt'] },
        },
        resources: [userTable.tableArn],
      }),
    ],
  }).attachToRole(role)
  new Policy(ensureUserRecordFunction, 'CognitoProfileReadPolicy', {
    statements: [
      new PolicyStatement({
        actions: ['cognito-idp:AdminGetUser'],
        resources: [cognitoUserPoolArn],
      }),
    ],
  }).attachToRole(role)
}
