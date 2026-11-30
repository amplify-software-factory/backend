/**
 * Reading Cognito's `identities` attribute into `AuthIdentity` rows.
 *
 * Pure: no SDK, no clock. The caller owns the timestamp.
 *
 * ─── Two shapes, one parser ───
 *
 * WARNING: **the same Cognito fact arrives in two different types depending on where you read it**, and
 * `identitiesAttribute` accepts both deliberately:
 *
 * | Source | Shape |
 * |---|---|
 * | An ID token claim, `event.identity.claims.identities` | an **array**, already parsed by AppSync |
 * | Cognito's `ListUsers`/`AdminGetUser` attribute | a **JSON string** |
 *
 * This function was written against the second when its caller was a scheduled reconciler reading
 * `ListUsers`. Its caller is now an AppSync mutation reading the token, which hands over the first. Passing
 * an array to `JSON.parse` throws, so tolerating both is what keeps the federated case from silently
 * recording nothing — see the `Array.isArray` branch below.
 *
 * ─── The field-name trap, which `AuthIdentity` exists to prevent ───
 *
 * WARNING: **inside Cognito's `identities` payload, `userId` is the *provider's* subject** — Google's or
 * Apple's own id for the person. `AuthIdentity.userId` means something completely different: the Cognito pool `sub`.
 *
 * `AuthIdentity`'s JSDoc calls conflating them "the mistake this model prevents", so the mapping below is
 * deliberately explicit rather than a spread: `entry.userId` becomes `providerSubject`, and the pool `sub`
 * arrives as a separate argument.
 */

/**
 * One row as DynamoDB receives it.
 *
 * NOTE: **a `type` rather than an `interface`, and the difference is load-bearing here.** TypeScript gives an
 * object type alias an implicit index signature and an interface none, so only this form is assignable to the
 * `Record<string, unknown>` that `./ensure-records.ts` writes. Switching it back to `interface` breaks the
 * handler's plan list with an error that names neither file.
 */
export type AuthIdentityRow = {
  createdAt: string
  /** Deterministic — `${provider}#${providerSubject}`, e.g. `APPLE#001234.fedcba98`. */
  id: string
  provider: string
  /** The provider's own subject id. **Never** the Cognito pool `sub`. */
  providerSubject: string
  /** The Cognito pool `sub`, which is `User.id`. */
  userId: string
}

interface CognitoIdentityEntry {
  providerName?: unknown
  /** Cognito's name for the **provider's** subject. See the warning in the module JSDoc. */
  userId?: unknown
}

interface ReadAuthIdentityRowsProps {
  createdAt: string
  /**
   * Cognito's `identities`, in either shape it comes in — an already-parsed array from an ID token
   * claim, or a JSON string from `ListUsers`. Absent for a native sign-up. See the module JSDoc.
   */
  identitiesAttribute: string | readonly unknown[] | undefined
  userId: string
}

// Also the allowlist: an unknown provider is skipped, not guessed, since id is built from this value.
// EMAIL and PHONE get no row: the pool already holds those identifiers, and copying one would put an email into a key.
const SIGN_IN_PROVIDER_BY_COGNITO_NAME: Readonly<Record<string, string>> = {
  Google: 'GOOGLE',
  SignInWithApple: 'APPLE',
}

/**
 * The rows a federated sign-up should write. Empty for a native one, and empty rather than throwing for
 * anything unparseable.
 *
 * Tolerant on purpose: its caller must not fail a sign-up over an identities payload nobody anticipated, so
 * recoverable; a user unable to finish signing up is not.
 */
export function readAuthIdentityRows({
  createdAt,
  identitiesAttribute,
  userId,
}: ReadAuthIdentityRowsProps): AuthIdentityRow[] {
  if (!identitiesAttribute) {
    return []
  }

  let entries: unknown
  if (Array.isArray(identitiesAttribute)) {
    // Already parsed — an ID token claim. Passing this to `JSON.parse` would throw.
    entries = identitiesAttribute
  } else if (typeof identitiesAttribute === 'string') {
    try {
      entries = JSON.parse(identitiesAttribute)
    } catch {
      return []
    }
  } else {
    return []
  }

  if (!Array.isArray(entries)) {
    return []
  }

  return entries.flatMap((entry: CognitoIdentityEntry) => {
    const provider =
      typeof entry.providerName === 'string'
        ? SIGN_IN_PROVIDER_BY_COGNITO_NAME[entry.providerName]
        : undefined
    const providerSubject = typeof entry.userId === 'string' ? entry.userId : undefined

    if (!provider || !providerSubject) {
      return []
    }

    return [
      {
        createdAt,
        id: `${provider}#${providerSubject}`,
        provider,
        providerSubject,
        userId,
      },
    ]
  })
}
