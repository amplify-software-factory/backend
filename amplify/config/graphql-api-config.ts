/**
 * Which Cognito app clients the GraphQL API's user-pool mode will accept a token from.
 *
 * WARNING: **`AMAZON_COGNITO_USER_POOLS` accepts a token from *any* app client in the pool unless told
 * otherwise.** Today the pool has one app client, so nothing is exposed. The first time another is added (an
 * admin tool, a server-to-server integration), its token would authenticate against this API as an ordinary
 * signed-in principal and reach every `allow.authenticated()` operation.
 *
 * NOTE: **a client-credentials token carries a `sub`, and it is the app client id.** The natural assumption is
 * the opposite, that such a token has no `sub` and therefore fails any owner rule. It does not fail: it succeeds
 * against a principal that is not a person, and `ensureUserRecord` would write a `User` row keyed to the app
 * client id. A rule keyed on `sub` cannot tell the difference, which is why the boundary is drawn before
 * authorization runs rather than inside it.
 *
 * ─── Why a client filter rather than a rule per model ───
 *
 * `AppIdClientRegex` is checked while the token is validated, before any `@auth` directive is evaluated, so it
 * fails closed for every operation at once, present and future. A per-model rule would have to be right on every
 * model forever, and the failure of forgetting one is a silent grant.
 *
 * This is the permanent statement of what the user-pool mode means: **a signed-in person from our own app
 * client.** Any app client added to the pool later is refused here by default, and a caller that is not a person
 * gets its own authorization mode.
 *
 */
import type { CfnGraphQLApi } from 'aws-cdk-lib/aws-appsync'

interface SetupGraphqlApiProps {
  /** The API, as `backend.data.resources.cfnResources.cfnGraphqlApi`. */
  readonly cfnGraphqlApi: Pick<CfnGraphQLApi, 'addPropertyOverride'>
  /** The app client people sign in through, as `backend.auth.resources.userPoolClient.userPoolClientId`. */
  readonly userPoolClientId: string
}

/** Restrict the user-pool authorization mode to the one app client our own clients sign in through. */
export function setupGraphqlApi({ cfnGraphqlApi, userPoolClientId }: SetupGraphqlApiProps): void {
  // L1 because Amplify's `defineData` exposes no way to set it, and anchored rather than a bare id: the value is
  // a regular expression, so an unanchored client id would also match anything containing it.
  cfnGraphqlApi.addPropertyOverride('UserPoolConfig.AppIdClientRegex', `^${userPoolClientId}$`)
}
