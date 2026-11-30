import type { CustomMessageTriggerEvent } from 'aws-lambda'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { projectConfig } from '../../../config/project-config'
import { handler } from '../handler'
import { buildSignInUrl } from '../invitation-email'

const PRODUCT = projectConfig.displayName

function invitationEvent(
  overrides: Partial<CustomMessageTriggerEvent['request']> = {},
  triggerSource: CustomMessageTriggerEvent['triggerSource'] = 'CustomMessage_AdminCreateUser',
): CustomMessageTriggerEvent {
  return {
    callerContext: { awsSdkVersion: '3', clientId: 'CLIENT_ID_NOT_APPLICABLE' },
    region: 'us-east-1',
    request: {
      clientMetadata: {
        inviterName: 'Bilal Korir',
        locale: 'en',
        organizationName: 'Qubit Creative Tech, Inc.',
      },
      codeParameter: '{####}',
      linkParameter: '{##Click Here##}',
      userAttributes: { email: 'liyan+test@example.com' },
      usernameParameter: '{username}',
      ...overrides,
    },
    response: { emailMessage: null, emailSubject: null, smsMessage: null },
    triggerSource,
    userName: 'sub-1',
    userPoolId: 'us-east-1_pool',
    version: '1',
  } as CustomMessageTriggerEvent
}

describe('custom-message handler', () => {
  beforeEach(() => {
    vi.stubEnv('WEB_APP_ORIGINS', 'http://localhost:4321 https://main.example.app')
  })
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
  })

  it('builds the invitation with both Cognito placeholders, the names and the sign-in link', async () => {
    const { response } = await handler(invitationEvent())
    expect(response.emailSubject).toBe(
      `Bilal Korir invited you to Qubit Creative Tech, Inc. on ${PRODUCT}`,
    )
    expect(response.emailMessage).toContain('{####}')
    expect(response.emailMessage).toContain('{username}')
    expect(response.emailMessage).toContain(`Join Qubit Creative Tech, Inc. on ${PRODUCT}`)
    expect(response.emailMessage).toContain(
      'href="http://localhost:4321/signin?email=liyan%2Btest%40example.com"',
    )
  })

  it('writes the email in Simplified Chinese for a zh-Hans inviter', async () => {
    const event = invitationEvent({
      clientMetadata: { inviterName: '李燕', locale: 'zh-Hans', organizationName: '量子科技' },
    })
    const { response } = await handler(event)
    expect(response.emailSubject).toBe(`李燕 邀请你加入 ${PRODUCT} 上的 量子科技`)
    expect(response.emailMessage).toContain('接受邀请')
    expect(response.emailMessage).toContain('lang="zh-Hans"')
  })

  it('escapes names, so a name cannot inject markup', async () => {
    const event = invitationEvent({
      clientMetadata: { inviterName: '<b>x</b>', locale: 'en', organizationName: 'A & "B"' },
    })
    const { response } = await handler(event)
    expect(response.emailMessage).not.toContain('<b>x</b>')
    expect(response.emailMessage).toContain('&lt;b&gt;x&lt;/b&gt;')
    expect(response.emailMessage).toContain('A &amp; &quot;B&quot;')
  })

  it('words the email without names when none were sent (unknown locale falls back to English)', async () => {
    const { response } = await handler(invitationEvent({ clientMetadata: { locale: 'fr' } }))
    expect(response.emailSubject).toBe(`You're invited to ${PRODUCT}`)
    expect(response.emailMessage).toContain(`Join your team on ${PRODUCT}`)
    expect(response.emailMessage).toContain('Your team invited you')
  })

  it("keeps the subject within Cognito's 140 characters for long names", async () => {
    const event = invitationEvent({
      clientMetadata: {
        inviterName: 'A'.repeat(120),
        locale: 'en',
        organizationName: 'B'.repeat(120),
      },
    })
    const { response } = await handler(event)
    expect(response.emailSubject?.length).toBe(140)
  })

  it('leaves every other message to the pool', async () => {
    const event = invitationEvent({}, 'CustomMessage_SignUp')
    const { response } = await handler(event)
    expect(response.emailMessage).toBeNull()
    expect(response.emailSubject).toBeNull()
  })

  it("links to the inviter's web app when this environment lists its origin", async () => {
    const event = invitationEvent({
      clientMetadata: { locale: 'en', webAppOrigin: 'https://main.example.app' },
    })
    const { response } = await handler(event)
    expect(response.emailMessage).toContain('href="https://main.example.app/signin?email=')
  })
  it("links to the environment's first web app for an unlisted origin", async () => {
    const event = invitationEvent({
      clientMetadata: { locale: 'en', webAppOrigin: 'https://phishing.example' },
    })
    const { response } = await handler(event)
    expect(response.emailMessage).not.toContain('phishing.example')
    expect(response.emailMessage).toContain('href="http://localhost:4321/signin?email=')
  })
  it('never throws: without web app origins the static template is sent', async () => {
    vi.stubEnv('WEB_APP_ORIGINS', '')
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const { response } = await handler(invitationEvent())
    expect(response.emailMessage).toBeNull()
  })
  it('never throws: with the variable unset the static template is sent', async () => {
    vi.stubEnv('WEB_APP_ORIGINS', undefined)
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const { response } = await handler(invitationEvent())
    expect(response.emailMessage).toBeNull()
  })
})

describe('buildSignInUrl', () => {
  it('omits the email parameter when there is no email', () => {
    expect(buildSignInUrl('https://example.com', '')).toBe('https://example.com/signin')
  })
})
