/**
 * The three Cognito permissions the federated-linking trigger needs.
 *
 * `defineAuth` attaches the trigger and brings the invoke permission with it, but its `access` list cannot
 * express `AdminLinkProviderForUser`, so the IAM is granted here.
 *
 * ─── Three actions, and no more ───
 *
 * | Action | What it is for |
 * |---|---|
 * | `ListUsers` | Find the one account holding a verified email |
 * | `AdminLinkProviderForUser` | The link itself |
 *
 * Deliberately **not** granted: `AdminGetUser` (`ListUsers` already returns status, `Enabled` and the
 * attributes needed), `AdminCreateUser`, `AdminSetUserPassword`, `AdminDisableUser`, `AdminDeleteUser`.
 * `AdminLinkProviderForUser` is the strongest permission in this backend — AWS's own guidance is that it
 * *"allows a user with an external federated identity to sign in as an existing user in the user pool"* — so
 * nothing else belongs beside it.
 *
 * ─── Why a standalone `Policy` instead of `addToRolePolicy` ───
 *
 * WARNING: **`addToRolePolicy` here is a circular dependency, and it is observed rather than theoretical.** It
 * writes into the role's **DefaultPolicy**, and CDK makes a `Function` depend on its own
 * `ServiceRoleDefaultPolicy`. The pool already depends on this Lambda, because the Lambda is its trigger, so
 * scoping the grant to that pool closes the loop and CloudFormation refuses the auth stack outright:
 *
 * ```
 * UserPool ──→ Lambda ──→ ServiceRoleDefaultPolicy ──→ UserPool
 * ```
 *
 * A **standalone `Policy` attached to the role** breaks that link and nothing else: the function depends on
 * its role, never on a policy attached separately, so `Policy → UserPool` no longer feeds back.
 *
 * NOTE: the cost is a deploy-time race the DefaultPolicy avoided — CDK's implicit dependency exists so a
 * function is never invocable before its permissions land. The window is the first deploy only, the failure is
 * path already exists to resolve.
 *
 * NOTE: **the wildcard is the fallback if this still does not deploy, and it is a real loss.** Scoping to
 * `userpool/*` keeps the role policy from naming the pool at all, which is how the reference implementation
 * escapes the same cycle — but a sandbox and a hosted branch share one AWS account routinely, and for an
 * action that grants sign-in as somebody else, a sandbox function reaching the production pool is the wrong
 * failure to accept. Record the risk in the code comment rather than quietly widening the grant.
 *
 */

import { Policy, PolicyStatement } from 'aws-cdk-lib/aws-iam'
import type { IFunction } from 'aws-cdk-lib/aws-lambda'

interface SetupPreSignUpProps {
  /** The trigger, as `backend.preSignUp.resources.lambda`. */
  readonly preSignUpFunction: IFunction
  /** The pool it reads and links within, as `backend.auth.resources.userPool.userPoolArn`. */
  readonly userPoolArn: string
}

/** Grant the trigger the three Cognito actions it needs, on one pool, without closing the loop. */
export function setupPreSignUp({ preSignUpFunction, userPoolArn }: SetupPreSignUpProps): void {
  const { role } = preSignUpFunction

  // Amplify always gives a defined function a role; this is a guard rather than an expectation, because
  // silently skipping the grant would surface as every federated sign-in refusing to link.
  if (!role) {
    throw new Error('pre-sign-up has no execution role to attach the Cognito linking policy to')
  }

  // Standalone, NOT `addToRolePolicy` — see the WARNING above. Changing this back breaks the deploy.
  const linkingPolicy = new Policy(preSignUpFunction, 'CognitoLinkingPolicy', {
    statements: [
      new PolicyStatement({
        actions: [
          'cognito-idp:AdminLinkProviderForUser',
          'cognito-idp:AdminListGroupsForUser',
          'cognito-idp:ListUsers',
        ],
        resources: [userPoolArn],
      }),
    ],
  })

  linkingPolicy.attachToRole(role)
}
