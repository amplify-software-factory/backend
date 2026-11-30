import { defineBackend } from '@aws-amplify/backend'
import { auth } from './auth/resource'
import { setupAssetsBucket } from './config/assets-bucket-config'
import { setupAssetsCdn } from './config/assets-cdn-config'
import { setupDataProtection } from './config/data-protection-config'
import { setupEnsureUserRecord } from './config/ensure-user-record-config'
import { setupGraphqlApi } from './config/graphql-api-config'
import { setupLambdaDataSources } from './config/lambda-data-sources-config'
import { setupManageAccount } from './config/manage-account-config'
import { setupManageLegalAcceptance } from './config/manage-legal-acceptance-config'
import { setupManageOrganization } from './config/manage-organization-config'
import { setupPreSignUp } from './config/pre-sign-up-config'
import { setupReceiveStripeEvent } from './config/receive-stripe-event-config'
import { setupSyncNotificationCounter } from './config/sync-notification-counter-config'
import { setupTimeToLive } from './config/time-to-live-config'
import { setupUserPool } from './config/user-pool-config'
import { data } from './data/resource'
import { customMessage } from './functions/custom-message/resource'
import { ensureUserRecord } from './functions/ensure-user-record/resource'
import { manageAccount } from './functions/manage-account/resource'
import { manageLegalAcceptance } from './functions/manage-legal-acceptance/resource'
import { manageOrganization } from './functions/manage-organization/resource'
import { preSignUp } from './functions/pre-sign-up/resource'
import { receiveStripeEvent } from './functions/receive-stripe-event/resource'
import { syncNotificationCounter } from './functions/sync-notification-counter/resource'
import { storage } from './storage/resource'

/**
 * The backend: the thin orchestrator.
 *
 * `defineBackend` with every resource, then one `setup*` call per infra concern from `./config`. No CDK belongs
 * here: IAM, environment injection, event sources and removal policies live in a config module.
 */
const backend = defineBackend({
  auth,
  customMessage,
  data,
  ensureUserRecord,
  manageAccount,
  manageLegalAcceptance,
  manageOrganization,
  preSignUp,
  receiveStripeEvent,
  storage,
  syncNotificationCounter,
})

// ─── Cognito ───
const { cfnUserPool, cfnUserPoolClient } = backend.auth.resources.cfnResources

setupUserPool({ cfnUserPool, cfnUserPoolClient })

// Restricts the user-pool authorization mode to the one app client people sign in through.
setupGraphqlApi({
  cfnGraphqlApi: backend.data.resources.cfnResources.cfnGraphqlApi,
  userPoolClientId: backend.auth.resources.userPoolClient.userPoolClientId,
})

// Federated sign-in linking. `defineAuth` attaches the trigger; `AdminLinkProviderForUser` is granted here.
setupPreSignUp({
  preSignUpFunction: backend.preSignUp.resources.lambda,
  userPoolArn: backend.auth.resources.userPool.userPoolArn,
})

// ─── Data ───
const { amplifyDynamoDbTables } = backend.data.resources.cfnResources

setupTimeToLive({
  idempotencyKeyTable: amplifyDynamoDbTables.IdempotencyKey,
  notificationTable: amplifyDynamoDbTables.Notification,
})

// One AppSync data source per operation-serving Lambda. Every key of `LAMBDA_DATA_SOURCES` goes here.
setupLambdaDataSources({
  data: backend.data,
  lambdas: {
    ensureUserRecord: backend.ensureUserRecord.resources.lambda,
    manageAccount: backend.manageAccount.resources.lambda,
    manageLegalAcceptance: backend.manageLegalAcceptance.resources.lambda,
    manageOrganization: backend.manageOrganization.resources.lambda,
  },
})

// Deletion protection and point-in-time recovery on prod's user pool and every model table.
setupDataProtection({ amplifyDynamoDbTables, cfnUserPool })

// ─── Account ───
// `ensure-user-record` creates the `User` row on sign-in, and activates an invitation. `manage-account` owns the
// profile and preference writes. `manage-legal-acceptance` owns the consent ledger. None of them is a
// Cognito trigger.
const { tables } = backend.data.resources

setupEnsureUserRecord({
  auditLogTable: tables.AuditLog,
  authIdentityTable: tables.AuthIdentity,
  cognitoUserPoolArn: backend.auth.resources.userPool.userPoolArn,
  cognitoUserPoolId: backend.auth.resources.userPool.userPoolId,
  ensureUserRecordFunction: backend.ensureUserRecord.resources.lambda,
  organizationMembershipTable: tables.OrganizationMembership,
  organizationTable: tables.Organization,
  userTable: tables.User,
})

setupManageAccount({
  manageAccountFunction: backend.manageAccount.resources.lambda,
  userTable: tables.User,
})

setupManageLegalAcceptance({
  legalAcceptanceTable: tables.LegalAcceptance,
  manageLegalAcceptanceFunction: backend.manageLegalAcceptance.resources.lambda,
})

// ─── Payments: webhook ingress only ───
// Stripe reaches this through a Lambda Function URL, since it cannot carry a Cognito token. No business
// handler is wired yet; the function verifies the signature and records each event id.
const stripeWebhookUrl = setupReceiveStripeEvent({
  idempotencyKeyTable: tables.IdempotencyKey,
  receiveStripeEventFunction: backend.receiveStripeEvent.resources.lambda,
})

// ─── Organizations ───
// One function owns organizations, roles and members. It decides the caller's authority from the organization, the
// caller's membership and the caller's role. The Cognito pool is for the member lifecycle: invite, suspend, remove.
setupManageOrganization({
  auditLogTable: tables.AuditLog,
  cognitoUserPoolArn: backend.auth.resources.userPool.userPoolArn,
  cognitoUserPoolId: backend.auth.resources.userPool.userPoolId,
  manageOrganizationFunction: backend.manageOrganization.resources.lambda,
  organizationMembershipTable: tables.OrganizationMembership,
  organizationRoleTable: tables.OrganizationRole,
  organizationTable: tables.Organization,
  userTable: tables.User,
})

// ─── Notifications ───
// The header badge counter. One stream subscriber keeps it in step with the `Notification` rows.
setupSyncNotificationCounter({
  notificationTable: tables.Notification,
  syncNotificationCounterFunction: backend.syncNotificationCounter.resources.lambda,
  userTable: tables.User,
})

// ─── Assets bucket and CDN ───
setupAssetsBucket(backend.storage.resources.cfnResources.cfnBucket)

// WARNING: the distribution goes in the storage stack, not `backend.createStack('cdn')`. A separate stack created a
// circular dependency.
const assetsCdn = setupAssetsCdn({
  bucket: backend.storage.resources.bucket,
  scope: backend.storage.stack,
})

// Published to `platform-config` through `amplify_outputs.json`. `custom` because CloudFront and Function URLs are
// not Amplify categories.
backend.addOutput({
  custom: {
    assetsCdnUrl: `https://${assetsCdn.distributionDomainName}`,
    stripeWebhookUrl,
  },
})

// TODO(alarms): call setupAlarms({ deadLetterQueues, functions, routeFunctions, scope }) to turn on the billed alarms.
