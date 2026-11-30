/**
 * pre-sign-up links a Google or Apple sign-in to the account that already holds that email.
 *
 * Without the link, someone who signed up with email and later taps *Continue with Apple* gets a second Cognito
 * `sub`. Every model authorizes on `identityClaim('sub')`, so that person lands in an empty account. From their side
 * that is data loss. The link keeps one person to one account.
 *
 * **Linking is not merging.** It attaches a new sign-in identity to an existing account. It never combines two
 * existing accounts. The refusals below keep the link safe.
 *
 * ─── The order, which is the whole logic ───
 *
 * 1. Not an external-provider sign-up → return untouched, no API calls.
 * 2. Auto-confirm. Auto-verify the email only if the provider verified it. Never auto-verify a phone, because an
 *    unverified phone would be the weakest identifier in the system.
 * 3. Untrusted provider, or no email worth acting on → return. A new account is correct.
 * 4. Exactly one account holds that email. Zero or several → return: several is a refusal, not a guess.
 * 5. `getLinkRefusal` finds no refusal for the destination. Otherwise return.
 * 6. Link.
 *
 * WARNING: **never make step 4 or 5 optional, and never `throw` from any step.** A refusal or a failure returns
 * untouched. Throwing instead fails a sign-in over a transient API error, with no friendly message available to
 * fail with.
 *
 * WARNING: **no `AuthIdentity` row is written here, and that is required.** Pre-sign-up runs *before* the
 * `User` row exists, so a write would point at nothing — `AuthIdentity`'s own JSDoc rules it out.
 * `ensure-user-record` writes them instead, in the same call that creates the `User` row. It also keeps this
 * Lambda touching Cognito only, which is what lets it stay a trigger at all: the row's creator could not,
 * because a trigger in the auth stack writing a data-stack table is a circular dependency CloudFormation
 * refuses.
 */

import {
  AdminLinkProviderForUserCommand,
  AdminListGroupsForUserCommand,
  CognitoIdentityProviderClient,
  ListUsersCommand,
  type UserType,
} from '@aws-sdk/client-cognito-identity-provider'
import type { PreSignUpTriggerHandler } from 'aws-lambda'
import { emitLinkOutcome } from './link-outcome-metric'
import {
  type FederatedIdentity,
  getLinkRefusal,
  isLinkableEmail,
  type LinkDestination,
  readFederatedIdentity,
} from './link-policy'

// Fetch two, not one: ListUsers has no ordering, so taking the first of several could link into the wrong account.
const CANDIDATE_PAGE_SIZE = 2

// Cognito allows a synchronous trigger five seconds, and that cannot be changed, so client setup cost matters.
const cognito = new CognitoIdentityProviderClient({})

async function linkToSoleCandidate(
  userPoolId: string,
  email: string,
  identity: FederatedIdentity,
): Promise<void> {
  const candidate = await findSoleCandidate(userPoolId, email)
  if (!candidate?.Username) {
    emitLinkOutcome('NOT_ATTEMPTED')

    return
  }

  const refusal = getLinkRefusal(await describeDestination(userPoolId, candidate))
  if (refusal) {
    // Not an error — a refusal is the system working. The metric is what makes the *rate* visible, which
    // is the only form in which `DESTINATION_NOT_CONFIRMED` says anything: one is ordinary, many is not.
    console.warn('federated link refused', { provider: identity.providerName, refusal })
    emitLinkOutcome(refusal)

    return
  }

  await cognito.send(
    new AdminLinkProviderForUserCommand({
      DestinationUser: {
        ProviderAttributeValue: candidate.Username,
        ProviderName: 'Cognito',
      },
      SourceUser: {
        ProviderAttributeName: 'Cognito_Subject',
        ProviderAttributeValue: identity.providerSubject,
        ProviderName: identity.providerName,
      },
      UserPoolId: userPoolId,
    }),
  )

  // The provider and the resolved account id only. Never the email, and never `event.userName`, which carries
  // the provider's subject.
  console.log('federated identity linked to an existing account', {
    matchedBy: 'VERIFIED_EMAIL',
    provider: identity.providerName,
    userId: candidate.Username,
  })
  emitLinkOutcome('LINKED')
}

async function describeDestination(
  userPoolId: string,
  candidate: UserType,
): Promise<LinkDestination> {
  const { Groups } = await cognito.send(
    new AdminListGroupsForUserCommand({ Username: candidate.Username, UserPoolId: userPoolId }),
  )

  return {
    emailVerified: readAttribute(candidate, 'email_verified') === 'true',
    enabled: candidate.Enabled === true,
    groups: (Groups ?? []).flatMap((group) => (group.GroupName ? [group.GroupName] : [])),
    // Present on a federated user and absent on a native one, which is what makes it the test for
    // whether this row can be a link destination at all.
    hasFederatedIdentity: readAttribute(candidate, 'identities') !== undefined,
    status: candidate.UserStatus ?? 'UNKNOWN',
  }
}

// Validated, not escaped: a rejected sign-in still creates an account, but a mis-escaped filter could match the wrong person.
async function findSoleCandidate(userPoolId: string, email: string): Promise<UserType | undefined> {
  const { Users } = await cognito.send(
    new ListUsersCommand({
      Filter: `email = "${email}"`,
      Limit: CANDIDATE_PAGE_SIZE,
      UserPoolId: userPoolId,
    }),
  )

  return Users?.length === 1 ? Users[0] : undefined
}

function readAttribute(user: UserType, name: string): string | undefined {
  return user.Attributes?.find((attribute) => attribute.Name === name)?.Value
}

export const handler: PreSignUpTriggerHandler = async (event) => {
  // Native sign-up and admin-created users keep Cognito's ordinary confirm-and-verify flow, and make no
  // API calls at all.
  if (event.triggerSource !== 'PreSignUp_ExternalProvider') {
    return event
  }

  const email = event.request.userAttributes?.email
  const emailVerified = event.request.userAttributes?.email_verified

  // A federated user has already proven themselves to the provider, so there is nothing for Cognito to
  // confirm. The email is marked verified only if the provider says it verified it.
  event.response.autoConfirmUser = true
  event.response.autoVerifyEmail = isLinkableEmail(email, emailVerified)
  // Never. Neither provider returns a phone, so a phone arriving here came from somewhere unvetted.
  event.response.autoVerifyPhone = false

  const identity = readFederatedIdentity(event.userName)
  if (!identity || !email || !isLinkableEmail(email, emailVerified)) {
    // Not a provider we link on, or no email we would act upon. A new account is the correct outcome.
    emitLinkOutcome('NOT_ATTEMPTED')

    return event
  }

  try {
    await linkToSoleCandidate(event.userPoolId, email, identity)
  } catch (error) {
    // Logged, never thrown: throwing would fail the sign-in over a transient API error.
    //
    // WARNING: a caught error does not move Lambda's `Errors` metric, so no alarm fires on this. The log
    // line is the only signal.
    console.error('federated link failed, a duplicate account was created', {
      error: error instanceof Error ? error.message : 'unknown',
      provider: identity.providerName,
    })
    emitLinkOutcome('FAILED')
  }

  return event
}
