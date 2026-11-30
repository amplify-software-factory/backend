/**
 * The only file in this Lambda that calls Cognito, and only to read. The AppSync event carries the access token's
 * claims, which have no `email` or `name`; the user pool has them.
 */
import {
  AdminGetUserCommand,
  type AttributeType,
  CognitoIdentityProviderClient,
} from '@aws-sdk/client-cognito-identity-provider'
import { env } from './env'

const client = new CognitoIdentityProviderClient({})

export interface CognitoProfile {
  email?: string
  fullName?: string
}

function readAttribute(attributes: AttributeType[] | undefined, name: string): string | undefined {
  const value = attributes?.find((attribute) => attribute.Name === name)?.Value?.trim()
  return value ? value : undefined
}

export async function getCognitoProfile(username: string): Promise<CognitoProfile> {
  const response = await client.send(
    new AdminGetUserCommand({ Username: username, UserPoolId: env.COGNITO_USER_POOL_ID }),
  )
  const email = readAttribute(response.UserAttributes, 'email')?.toLowerCase()
  const fullName = readAttribute(response.UserAttributes, 'name')
  return {
    ...(email === undefined ? {} : { email }),
    ...(fullName === undefined ? {} : { fullName }),
  }
}
