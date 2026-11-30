/**
 * Tests for the pre-sign-up trigger against a mocked Cognito.
 *
 * Two properties matter more than the happy path:
 *
 * - **It never blocks a sign-up.** Every failure and every refusal must still return the event, because
 *   throwing here fails somebody's sign-in over a transient API error and Cognito offers no friendly way
 *   to say so.
 * - **It never links when it should not.** The refusal branches have their own tests in
 *   `link-policy.test.ts`; these assert the handler actually consults them and stops.
 *
 * `mockClient` patches the client prototype, so it intercepts the module-scope client. No env setup: the
 * handler reads `userPoolId` off the event rather than from the environment, which is the one thing worth
 * copying wholesale from the reference implementation — no injection means no auth-stack dependency.
 */

import {
  AdminLinkProviderForUserCommand,
  AdminListGroupsForUserCommand,
  CognitoIdentityProviderClient,
  ListUsersCommand,
  type UserType,
} from '@aws-sdk/client-cognito-identity-provider'
import type { PreSignUpTriggerEvent } from 'aws-lambda'
import { mockClient } from 'aws-sdk-client-mock'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { handler } from '../handler'

const cognitoMock = mockClient(CognitoIdentityProviderClient)

interface EventOverrides {
  email?: string
  emailVerified?: string
  triggerSource?: PreSignUpTriggerEvent['triggerSource']
  userName?: string
}

function buildEvent(overrides: EventOverrides = {}): PreSignUpTriggerEvent {
  return {
    callerContext: { awsSdkVersion: 'aws-sdk-unknown', clientId: 'client-id' },
    region: 'eu-west-1',
    request: {
      userAttributes: {
        ...(overrides.email === undefined ? {} : { email: overrides.email }),
        ...(overrides.emailVerified === undefined
          ? {}
          : { email_verified: overrides.emailVerified }),
      },
      validationData: {},
    },
    response: { autoConfirmUser: false, autoVerifyEmail: false, autoVerifyPhone: false },
    triggerSource: overrides.triggerSource ?? 'PreSignUp_ExternalProvider',
    userName: overrides.userName ?? 'Google_1234567890',
    userPoolId: 'eu-west-1_testpool',
    version: '1',
  } as PreSignUpTriggerEvent
}

/** A native, confirmed, verified, non-staff account — the only shape that may be linked into. */
function nativeCandidate(username = 'existing-sub'): UserType {
  return {
    Attributes: [{ Name: 'email_verified', Value: 'true' }],
    Enabled: true,
    Username: username,
    UserStatus: 'CONFIRMED',
  }
}

function run(event: PreSignUpTriggerEvent) {
  return handler(event, {} as never, (() => {}) as never)
}

const verifiedGoogle: EventOverrides = {
  email: 'someone@example.com',
  emailVerified: 'true',
}

beforeEach(() => {
  cognitoMock.reset()
  vi.spyOn(console, 'log').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('pre-sign-up, native sign-ups', () => {
  it('leaves a native sign-up completely alone', async () => {
    const result = await run(buildEvent({ ...verifiedGoogle, triggerSource: 'PreSignUp_SignUp' }))

    expect(result?.response.autoConfirmUser).toBe(false)
    expect(cognitoMock.calls()).toHaveLength(0)
  })

  it('leaves an admin-created user alone', async () => {
    const result = await run(
      buildEvent({ ...verifiedGoogle, triggerSource: 'PreSignUp_AdminCreateUser' }),
    )

    expect(result?.response.autoConfirmUser).toBe(false)
    expect(cognitoMock.calls()).toHaveLength(0)
  })
})

describe('pre-sign-up, auto-confirm and auto-verify', () => {
  it('confirms a federated user and marks a provider-verified email verified', async () => {
    cognitoMock.on(ListUsersCommand).resolves({ Users: [] })

    const result = await run(buildEvent(verifiedGoogle))

    expect(result?.response.autoConfirmUser).toBe(true)
    expect(result?.response.autoVerifyEmail).toBe(true)
  })

  it('confirms but does not verify an email the provider did not verify', async () => {
    const result = await run(buildEvent({ email: 'someone@example.com', emailVerified: 'false' }))

    expect(result?.response.autoConfirmUser).toBe(true)
    expect(result?.response.autoVerifyEmail).toBe(false)
  })

  it('never auto-verifies a phone', async () => {
    // Neither provider returns one, so anything arriving here came from somewhere unvetted — and a verified
    // phone is an account-recovery path.
    const result = await run(buildEvent(verifiedGoogle))

    expect(result?.response.autoVerifyPhone).toBe(false)
  })
})

describe('pre-sign-up, when it does not look up at all', () => {
  it('does not look up for an untrusted provider', async () => {
    await run(buildEvent({ ...verifiedGoogle, userName: 'Facebook_999' }))

    expect(cognitoMock.calls()).toHaveLength(0)
  })

  it('does not look up on an unverified email', async () => {
    await run(buildEvent({ email: 'someone@example.com', emailVerified: 'false' }))

    expect(cognitoMock.calls()).toHaveLength(0)
  })

  it('does not look up when the verified flag is missing entirely', async () => {
    // The state when a provider's attributeMapping omits email_verified. Fails closed.
    await run(buildEvent({ email: 'someone@example.com' }))

    expect(cognitoMock.calls()).toHaveLength(0)
  })

  it('does not look up when there is no email', async () => {
    await run(buildEvent({ emailVerified: 'true' }))

    expect(cognitoMock.calls()).toHaveLength(0)
  })
})

describe('pre-sign-up, linking', () => {
  it('links a verified email to the single account holding it', async () => {
    cognitoMock.on(ListUsersCommand).resolves({ Users: [nativeCandidate()] })
    cognitoMock.on(AdminListGroupsForUserCommand).resolves({ Groups: [] })
    cognitoMock.on(AdminLinkProviderForUserCommand).resolves({})

    await run(buildEvent(verifiedGoogle))

    const link = cognitoMock.commandCalls(AdminLinkProviderForUserCommand)
    expect(link).toHaveLength(1)
    expect(link[0]?.args[0].input.DestinationUser).toEqual({
      ProviderAttributeValue: 'existing-sub',
      ProviderName: 'Cognito',
    })
    expect(link[0]?.args[0].input.SourceUser).toEqual({
      ProviderAttributeName: 'Cognito_Subject',
      ProviderAttributeValue: '1234567890',
      ProviderName: 'Google',
    })
  })

  it('does not link when nobody holds the email', async () => {
    cognitoMock.on(ListUsersCommand).resolves({ Users: [] })

    await run(buildEvent(verifiedGoogle))

    expect(cognitoMock.commandCalls(AdminLinkProviderForUserCommand)).toHaveLength(0)
  })

  it('refuses to guess when more than one account holds the email', async () => {
    // ListUsers gives no ordering guarantee, so taking the first would link somebody's identity into an
    // arbitrary account.
    cognitoMock
      .on(ListUsersCommand)
      .resolves({ Users: [nativeCandidate('one'), nativeCandidate('two')] })

    await run(buildEvent(verifiedGoogle))

    expect(cognitoMock.commandCalls(AdminLinkProviderForUserCommand)).toHaveLength(0)
  })

  it('refuses an unconfirmed destination, closing the pre-hijack', async () => {
    cognitoMock
      .on(ListUsersCommand)
      .resolves({ Users: [{ ...nativeCandidate(), UserStatus: 'UNCONFIRMED' }] })
    cognitoMock.on(AdminListGroupsForUserCommand).resolves({ Groups: [] })

    await run(buildEvent(verifiedGoogle))

    expect(cognitoMock.commandCalls(AdminLinkProviderForUserCommand)).toHaveLength(0)
  })

  it('refuses a staff destination', async () => {
    cognitoMock.on(ListUsersCommand).resolves({ Users: [nativeCandidate()] })
    cognitoMock.on(AdminListGroupsForUserCommand).resolves({ Groups: [{ GroupName: 'support' }] })

    await run(buildEvent(verifiedGoogle))

    expect(cognitoMock.commandCalls(AdminLinkProviderForUserCommand)).toHaveLength(0)
  })

  it('refuses a destination that is itself federated', async () => {
    cognitoMock.on(ListUsersCommand).resolves({
      Users: [
        {
          ...nativeCandidate(),
          Attributes: [
            { Name: 'email_verified', Value: 'true' },
            { Name: 'identities', Value: '[{"providerName":"SignInWithApple"}]' },
          ],
        },
      ],
    })
    cognitoMock.on(AdminListGroupsForUserCommand).resolves({ Groups: [] })

    await run(buildEvent(verifiedGoogle))

    expect(cognitoMock.commandCalls(AdminLinkProviderForUserCommand)).toHaveLength(0)
  })
})

describe('pre-sign-up, failure never blocks', () => {
  it('still confirms when the lookup throws', async () => {
    cognitoMock.on(ListUsersCommand).rejects(new Error('throttled'))

    const result = await run(buildEvent(verifiedGoogle))

    expect(result?.response.autoConfirmUser).toBe(true)
  })

  it('still confirms when the link throws', async () => {
    cognitoMock.on(ListUsersCommand).resolves({ Users: [nativeCandidate()] })
    cognitoMock.on(AdminListGroupsForUserCommand).resolves({ Groups: [] })
    cognitoMock.on(AdminLinkProviderForUserCommand).rejects(new Error('boom'))

    const result = await run(buildEvent(verifiedGoogle))

    expect(result?.response.autoConfirmUser).toBe(true)
  })

  it('still confirms when the group lookup throws', async () => {
    cognitoMock.on(ListUsersCommand).resolves({ Users: [nativeCandidate()] })
    cognitoMock.on(AdminListGroupsForUserCommand).rejects(new Error('boom'))

    const result = await run(buildEvent(verifiedGoogle))

    expect(result?.response.autoConfirmUser).toBe(true)
    expect(cognitoMock.commandCalls(AdminLinkProviderForUserCommand)).toHaveLength(0)
  })
})

describe('pre-sign-up, what reaches the log', () => {
  it('logs neither the email nor the raw federated username', async () => {
    const logSpy = vi.spyOn(console, 'log')
    cognitoMock.on(ListUsersCommand).resolves({ Users: [nativeCandidate()] })
    cognitoMock.on(AdminListGroupsForUserCommand).resolves({ Groups: [] })
    cognitoMock.on(AdminLinkProviderForUserCommand).resolves({})

    await run(buildEvent(verifiedGoogle))

    const logged = JSON.stringify(logSpy.mock.calls)
    expect(logged).not.toContain('someone@example.com')
    expect(logged).not.toContain('Google_1234567890')
    expect(logged).not.toContain('1234567890')
  })

  it('records the refusal reason, so an attempted pre-hijack is visible', async () => {
    const warnSpy = vi.spyOn(console, 'warn')
    cognitoMock
      .on(ListUsersCommand)
      .resolves({ Users: [{ ...nativeCandidate(), UserStatus: 'UNCONFIRMED' }] })
    cognitoMock.on(AdminListGroupsForUserCommand).resolves({ Groups: [] })

    await run(buildEvent(verifiedGoogle))

    expect(JSON.stringify(warnSpy.mock.calls)).toContain('DESTINATION_NOT_CONFIRMED')
  })
})
