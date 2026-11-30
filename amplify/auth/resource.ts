import { defineAuth, secret } from '@aws-amplify/backend'
import { projectConfig } from '../config/project-config'
import { customMessage } from '../functions/custom-message/resource'
import { preSignUp } from '../functions/pre-sign-up/resource'

/**
 * Cognito: identity and group membership. Holds sign-in identifiers and what drives group assignment, nothing else.
 * Profile fields live on the `User` row in the data stack.
 *
 * ─── Fixed at creation ───
 *
 * Sign-in identifiers (`loginWith`) and custom attributes cannot change without a new pool and a user migration. No
 * custom attribute is declared, so none is ever fixed by mistake.
 *
 * ─── Phone is an alias only ───
 *
 * Enabling phone sign-in reroutes sign-up verification and account recovery to SMS. `config/user-pool-config.ts`
 * pins both back to email.
 *
 * ─── Groups ───
 *
 * `admin`, `moderator` and `support` are the staff tiers. An ordinary member has no group. Organization roles are not
 * groups: a group is global, so `organization_admin` would mean "an admin of something" rather than of one
 * organization. Organization authority comes from the membership and role rows (`../data/models/organization-models.ts`).
 *
 * `auth/` must not import from `data/`: the two synthesize into separate nested stacks, and a cross-import creates a
 * CloudFormation cycle. The group names are kept in step with `../data/staff-audiences.ts` by review.
 *
 * ─── Federated sign-in ───
 *
 * Google and Apple are configured and hidden from users in this version. They need the six provider secrets to exist
 * before the pool deploys. A missing secret fails at deploy, not at synth. `pnpm sandbox` and the branch build write a
 * placeholder for each missing one (`scripts/secrets/secrets-set-placeholders.sh`).
 *
 * Prep for the future: the app registers no URL scheme yet, so the OAuth redirect has nowhere to land. Federation stays
 * off the screens until that and the sign-in buttons ship.
 */
export const auth = defineAuth({
  groups: ['admin', 'moderator', 'support'],
  loginWith: {
    email: true,
    externalProviders: {
      // The scheme is reverse-domain (`projectConfig.mobileScheme`). A bare one could be registered by any other app on
      // the device, which turns an OAuth redirect into an authorization-code interception risk.
      callbackUrls: [`${projectConfig.mobileScheme}://oauth/callback`],
      google: {
        attributeMapping: {
          email: 'email',
          // WARNING: `emailVerified` is required. The pre-sign-up trigger refuses to link an unverified address, and an
          // unmapped claim never reaches it. Without it, every federated sign-in becomes a duplicate account.
          emailVerified: 'email_verified',
        },
        clientId: secret('GOOGLE_CLIENT_ID'),
        clientSecret: secret('GOOGLE_CLIENT_SECRET'),
        // Only the email is used. Name and photo come from the member's own profile.
        scopes: ['email', 'openid'],
      },
      logoutUrls: [`${projectConfig.mobileScheme}://oauth/signout`],
      signInWithApple: {
        attributeMapping: {
          email: 'email',
          emailVerified: 'email_verified',
        },
        clientId: secret('APPLE_CLIENT_ID'),
        keyId: secret('APPLE_KEY_ID'),
        privateKey: secret('APPLE_PRIVATE_KEY'),
        // Not `name`. Apple returns it on the first authorization only, so nothing may depend on it.
        scopes: ['email'],
        teamId: secret('APPLE_TEAM_ID'),
      },
    },
    phone: true,
  },
  // `OPTIONAL`: the pool supports MFA and nobody is enrolled until they opt in.
  //
  // WARNING: `sms: true` bills per message and needs an SNS spend limit and an origination identity before it works.
  // TOTP is free. Prefer TOTP when MFA is switched on for real.
  multifactor: {
    mode: 'OPTIONAL',
    sms: true,
    totp: true,
  },
  // WARNING: there is no `postConfirmation` trigger, and a trigger that writes a table breaks the deploy. A trigger
  // listed here is created in the auth stack, so any DynamoDB grant it carries becomes an auth→data edge, and
  // `defineData` reads this pool in the opposite direction. That closes a CloudFormation cycle. The `User` row is
  // created by `ensure-user-record`, a client-invoked mutation in the data stack. `pre-sign-up` touches Cognito only, and
  // `custom-message` (the invitation email) touches nothing.
  triggers: {
    customMessage,
    preSignUp,
  },
  // WARNING: no custom attributes. One cannot be removed or retyped once the pool exists. `cognito:groups` arrives on
  // every token already, and `allow.groups(…)` authorizes against it.
  userAttributes: {
    email: {
      mutable: true,
      required: false,
    },
    phoneNumber: {
      mutable: true,
      required: false,
    },
  },
})
