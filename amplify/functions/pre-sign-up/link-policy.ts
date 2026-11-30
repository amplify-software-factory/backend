/**
 * Reading a federated sign-in safely — which providers we trust, and what their claims mean.
 *
 * Pure: no SDK, no env, no clock. Every decision about *whether* an identity may be linked is made here
 * so the branches are cheap to test, which matters because each one is a takeover vector if it is wrong.
 *
 * Prep for the future: an invited member who signs in with Google or Apple before setting a password gets a second
 * account, because linking into a user who is not `CONFIRMED` is refused (`DESTINATION_NOT_CONFIRMED`). The buttons
 * are hidden in this version, so the gap is unreachable from the app. Revisit this rule when the buttons ship.
 */

export interface FederatedIdentity {
  /** As Cognito names it — `Google`, `SignInWithApple`. Already checked against the allowlist. */
  providerName: string
  /** The provider's own subject id. Never the Cognito `sub`; `AuthIdentity` keeps that straight. */
  providerSubject: string
}

/** An existing pool user, reduced to what decides whether an identity may be linked into it. */
export interface LinkDestination {
  emailVerified: boolean
  enabled: boolean
  groups: readonly string[]
  hasFederatedIdentity: boolean
  status: string
}

export type LinkRefusal =
  | 'DESTINATION_ALREADY_FEDERATED'
  | 'DESTINATION_DISABLED'
  | 'DESTINATION_EMAIL_UNVERIFIED'
  | 'DESTINATION_IS_STAFF'
  | 'DESTINATION_NOT_CONFIRMED'

// A second signal for the identities attribute. ListUsers does not document returning it, so this check stands on its own.
const EXTERNAL_PROVIDER_STATUS = 'EXTERNAL_PROVIDER'

// Rejects rather than escapes: the value enters ListUsers' filter, where a double quote ends the literal.
// A rejected sign-in still creates an account; a mis-escaped one could match the wrong person.
const SAFE_EMAIL = /^[^\s"'\\@]+@[^\s"'\\@]+\.[^\s"'\\@]+$/

const STAFF_GROUPS: ReadonlySet<string> = new Set(['admin', 'moderator', 'support'])

// WARNING: an allowlist, not a parse. AdminLinkProviderForUser links whoever we name, so an open provider would let an attacker register a victim's address and be linked into the victim's account.
const TRUSTED_PROVIDERS: ReadonlySet<string> = new Set(['Google', 'SignInWithApple'])

/**
 * Why this account may not be linked into, or `undefined` if it may be.
 *
 * Five refusals, in the order checked. Each closes a different hole:
 *
 * - **Already federated** cannot be a destination at all — `AdminLinkProviderForUser` wants a native user
 *   on the `Cognito` side and Cognito rejects an external one. First, so it wins over the status check.
 * - **Not confirmed** is the pre-hijack. Cognito enforces alias uniqueness only among *confirmed* users,
 *   so an attacker can sign up natively with somebody else's address, never confirm, and wait. Linking
 *   into that row hands them the real owner's account.
 * - **Disabled** is an account someone turned off on purpose; a new sign-in identity must not reopen it.
 * - **Email not verified** means the address was never proven on this account either, so matching on it
 *   proves nothing about who owns it.
 * - **Staff** accounts are never linked into, so a provider sign-in can never gain staff access.
 */
export function getLinkRefusal(destination: LinkDestination): LinkRefusal | undefined {
  // Checked before the status, and the order is the point. A federated user's status is
  // `EXTERNAL_PROVIDER`, so the confirmed check below would refuse it anyway — but under the wrong reason,
  // and the reason is what a reader diagnoses from. Two signals, because either alone could be absent.
  if (destination.hasFederatedIdentity || destination.status === EXTERNAL_PROVIDER_STATUS) {
    return 'DESTINATION_ALREADY_FEDERATED'
  }
  if (destination.status !== 'CONFIRMED') {
    return 'DESTINATION_NOT_CONFIRMED'
  }
  if (!destination.enabled) {
    return 'DESTINATION_DISABLED'
  }
  if (!destination.emailVerified) {
    return 'DESTINATION_EMAIL_UNVERIFIED'
  }
  if (destination.groups.some((group) => STAFF_GROUPS.has(group))) {
    return 'DESTINATION_IS_STAFF'
  }

  return undefined
}

/**
 * Whether an email claim may be used to find an existing account.
 *
 * Both conditions are load-bearing. **`email_verified` must be the string `'true'`** — Cognito passes
 * attributes as strings, and an unverified address is an address the sign-in's owner may not control.
 * **The shape must be safe** for the reason `SAFE_EMAIL` gives.
 */
export function isLinkableEmail(
  email: string | undefined,
  emailVerified: string | undefined,
): boolean {
  return emailVerified === 'true' && email !== undefined && SAFE_EMAIL.test(email)
}

/**
 * Split a federated Cognito username into provider and subject, and refuse anything unrecognised.
 *
 * The format is `ProviderName_ProviderSubject`, and a subject may itself contain underscores and dots —
 * `SignInWithApple_000123.abc_xyz` is one identity, not two.
 *
 * NOTE: **matched against the allowlist rather than trusted as parsed.** A provider named `My_IdP` would
 * otherwise split into `My` plus a subject beginning `IdP_`, naming the wrong provider in a link call.
 * Checking the prefix against known names sidesteps the ambiguity instead of guessing at it.
 */
export function readFederatedIdentity(userName: string): FederatedIdentity | undefined {
  for (const providerName of TRUSTED_PROVIDERS) {
    const prefix = `${providerName}_`

    if (userName.startsWith(prefix)) {
      const providerSubject = userName.slice(prefix.length)

      return providerSubject.length > 0 ? { providerName, providerSubject } : undefined
    }
  }

  return undefined
}
