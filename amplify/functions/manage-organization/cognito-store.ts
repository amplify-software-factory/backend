/**
 * The only file that calls Cognito. Every call is an admin action on one member's account in this function's pool.
 *
 * Member accounts use their email as the username. An invited member's temporary password arrives by email, from
 * Cognito's default sender. The sender moves to SES before production invites (`user-pool-config.ts`).
 */
import { randomBytes } from 'node:crypto'
import {
  AdminCreateUserCommand,
  AdminDisableUserCommand,
  AdminEnableUserCommand,
  AdminGetUserCommand,
  AdminSetUserPasswordCommand,
  AdminUserGlobalSignOutCommand,
  CognitoIdentityProviderClient,
} from '@aws-sdk/client-cognito-identity-provider'
import {
  type InvitationEmailContext,
  toInvitationClientMetadata,
} from '../shared/invitation-email-metadata'
import { env } from './env'

const client = new CognitoIdentityProviderClient({})

/** Create the account and send the invitation. Returns the new account's `sub`, which becomes `User.id`. */
export async function createInvitedAccount(
  email: string,
  fullName: string,
  invitation: InvitationEmailContext,
): Promise<string> {
  const response = await client.send(
    new AdminCreateUserCommand({
      ClientMetadata: toInvitationClientMetadata(invitation),
      DesiredDeliveryMediums: ['EMAIL'],
      UserAttributes: [
        { Name: 'email', Value: email },
        { Name: 'email_verified', Value: 'true' },
        { Name: 'name', Value: fullName },
      ],
      Username: email,
      UserPoolId: env.COGNITO_USER_POOL_ID,
    }),
  )
  const sub = response.User?.Attributes?.find((attribute) => attribute.Name === 'sub')?.Value
  if (!sub) {
    throw new Error('Cognito created a user with no sub')
  }
  return sub
}

/** Send the invitation again. Cognito allows this only while the account still waits for its first password. */
export async function resendInvitation(
  email: string,
  invitation: InvitationEmailContext,
): Promise<void> {
  await client.send(
    new AdminCreateUserCommand({
      ClientMetadata: toInvitationClientMetadata(invitation),
      MessageAction: 'RESEND',
      Username: email,
      UserPoolId: env.COGNITO_USER_POOL_ID,
    }),
  )
}

/**
 * Invite a returning member (removed, then invited again) the way a new one is: a throwaway temporary password puts
 * the account back to waiting for its first password, and the resend then emails the invitation with a fresh one.
 */
export async function restartInvitation(
  email: string,
  invitation: InvitationEmailContext,
): Promise<void> {
  await client.send(
    new AdminSetUserPasswordCommand({
      Password: `${randomBytes(24).toString('base64url')}Aa1!`,
      Permanent: false,
      Username: email,
      UserPoolId: env.COGNITO_USER_POOL_ID,
    }),
  )
  await resendInvitation(email, invitation)
}

/** The account's `sub` and its Cognito status, or null when no account exists under that username. */
export async function getCognitoAccount(
  username: string,
): Promise<{ status: string | undefined; sub: string | undefined } | null> {
  try {
    const response = await client.send(
      new AdminGetUserCommand({ Username: username, UserPoolId: env.COGNITO_USER_POOL_ID }),
    )
    return {
      status: response.UserStatus,
      sub: response.UserAttributes?.find((attribute) => attribute.Name === 'sub')?.Value,
    }
  } catch (error) {
    if (error instanceof Error && error.name === 'UserNotFoundException') {
      return null
    }
    throw error
  }
}

/** Block or allow sign-in for one member's account. */
export async function setSignInEnabled(username: string, enabled: boolean): Promise<void> {
  const UserPoolId = env.COGNITO_USER_POOL_ID
  await client.send(
    enabled
      ? new AdminEnableUserCommand({ Username: username, UserPoolId })
      : new AdminDisableUserCommand({ Username: username, UserPoolId }),
  )
}

/** End every session the account has on any device. */
export async function signOutEverywhere(username: string): Promise<void> {
  await client.send(
    new AdminUserGlobalSignOutCommand({ Username: username, UserPoolId: env.COGNITO_USER_POOL_ID }),
  )
}
