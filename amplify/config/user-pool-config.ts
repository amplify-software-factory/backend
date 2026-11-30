/**
 * User-pool settings `defineAuth` does not expose, set on the L1 `CfnUserPool` because Amplify derives each
 * of them from `loginWith` and offers no override.
 *
 * ─── Why most of these exist at all ───
 *
 * `auth/resource.ts` enables **both email and phone** as sign-in identifiers. That one choice changes
 * Cognito's defaults for sign-up verification and for account recovery, and both new defaults route codes to
 * **SMS** — which silently fails on a new pool until SMS is provisioned. `setSignUpVerificationChannel` and
 * `setAccountRecovery` pin both back to email, and `setEmailConfiguration` makes the email they send ours.
 *
 * **So these are not optional polish. Without them nobody can sign up or reset a password**, and the failure
 * gives no reason why.
 *
 */

import type { CfnUserPool, CfnUserPoolClient } from 'aws-cdk-lib/aws-cognito'
import {
  verificationEmailSubject,
  verificationEmailTemplate,
} from '../auth/verification-email-template'
import { projectConfig } from './project-config'

interface SetupUserPoolProps {
  readonly cfnUserPool: CfnUserPool
  /** The app client, which is where the write allowlist lives — not on the pool. */
  readonly cfnUserPoolClient: CfnUserPoolClient
}

// Recovery tries email first. With email and phone both enabled, Cognito defaults to phone (SMS), which fails until SMS is provisioned.
// Phone stays at priority 2 and works once SMS is set up. Lowest priority is tried first.
function setAccountRecovery(cfnUserPool: CfnUserPool): void {
  cfnUserPool.accountRecoverySetting = {
    recoveryMechanisms: [
      { name: 'verified_email', priority: 1 },
      { name: 'verified_phone_number', priority: 2 },
    ],
  }
}

// Allowlist: a client may write only the attributes named here, so an attribute added later is unwritable by clients by default.
// Backend IAM can still write any attribute. Mapping emailVerified from an IdP is a different mechanism and is unaffected.
// WARNING: this replaces Cognito's default wholesale. Every attribute a client legitimately writes must be listed.
// WARNING: email_verified must NOT be listed. Cognito refuses the client, since only AdminUpdateUserAttributes may change it.
// readAttributes stays at its default: cognito:groups is not an attribute, so no list reaches it.
function setAppClientWriteAttributes(cfnUserPoolClient: CfnUserPoolClient): void {
  cfnUserPoolClient.writeAttributes = [
    // A member's work email is read-only for the member. It changes only through an admin. Naming `email_verified`
    // here fails the deploy; it is administrator-only.
    'phone_number',
    // Nothing else. Every attribute absent from this list is unwritable by a client, so one added later is closed on
    // arrival.
  ]
}

function setDeviceTracking(cfnUserPool: CfnUserPool): void {
  cfnUserPool.deviceConfiguration = {
    challengeRequiredOnNewDevice: false,
    deviceOnlyRememberedOnUserPrompt: false,
  }
}

// English only: the pool has one invite template. A Chinese (Simplified) invite needs a second template or a language choice at invite time.
// {username} and {####} are the placeholders for the sign-in name and the temporary password. Keep both.
const INVITE_EMAIL_SUBJECT = `You are invited to ${projectConfig.displayName}`
const INVITE_EMAIL_MESSAGE = `You have been invited to join an organization on ${projectConfig.displayName}.

Sign in with this email address: {username}
Temporary password: {####}

The password works for 7 days. You will be asked to choose your own password when you first sign in.`

// COGNITO_DEFAULT is capped at 50 emails a day, pool-wide. Fine for a sandbox, not for launch: sign-ups stop partway through a day with no error on our side.
// TODO: move to SES before the first real users arrive. The template reference does not change.
function setEmailConfiguration(cfnUserPool: CfnUserPool): void {
  // Prep for the future: Cognito's default sender has a low daily cap; switch to SES before production invites.
  cfnUserPool.emailConfiguration = {
    emailSendingAccount: 'COGNITO_DEFAULT',
  }
  cfnUserPool.adminCreateUserConfig = {
    // Owners still sign themselves up. Admins may also create accounts, which is how a member is invited.
    allowAdminCreateUserOnly: false,
    inviteMessageTemplate: {
      emailMessage: INVITE_EMAIL_MESSAGE,
      emailSubject: INVITE_EMAIL_SUBJECT,
    },
  }

  cfnUserPool.verificationMessageTemplate = {
    defaultEmailOption: 'CONFIRM_WITH_CODE',
    emailMessage: verificationEmailTemplate,
    emailSubject: verificationEmailSubject,
  }
}

// Length, not composition rules, is the control: composition rules push people toward predictable substitutions. Keep the client validator in step.
function setPasswordPolicy(cfnUserPool: CfnUserPool): void {
  cfnUserPool.policies = {
    passwordPolicy: {
      minimumLength: 8,
      requireLowercase: false,
      requireNumbers: false,
      requireSymbols: false,
      requireUppercase: false,
      // The invite's temporary password, and the invite's expiry. Admin-created accounts hold it for this long.
      temporaryPasswordValidityDays: 7,
    },
  }
}

// Confirmation codes go by email. With phone sign-in enabled, Cognito auto-verifies by SMS, which fails silently in a new pool.
// WARNING: attributesRequireVerificationBeforeUpdate must be a subset of autoVerifiedAttributes. Change both together, or pool creation fails.
function setSignUpVerificationChannel(cfnUserPool: CfnUserPool): void {
  cfnUserPool.autoVerifiedAttributes = ['email']
  cfnUserPool.userAttributeUpdateSettings = {
    attributesRequireVerificationBeforeUpdate: ['email'],
  }
}

/** Apply every pool and app-client setting Amplify does not expose. */
export function setupUserPool({ cfnUserPool, cfnUserPoolClient }: SetupUserPoolProps): void {
  setSignUpVerificationChannel(cfnUserPool)
  setAccountRecovery(cfnUserPool)
  setEmailConfiguration(cfnUserPool)
  setPasswordPolicy(cfnUserPool)
  setDeviceTracking(cfnUserPool)
  setAppClientWriteAttributes(cfnUserPoolClient)
}
