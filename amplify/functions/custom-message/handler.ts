import type { CustomMessageTriggerEvent } from 'aws-lambda'
import { readInvitationClientMetadata } from '../shared/invitation-email-metadata'
import { readEnv } from './env'
import { buildInvitationEmail, buildSignInUrl, pickWebAppOrigin } from './invitation-email'

// Never throws: a trigger error makes Cognito fail the invitation itself, so on any failure the pool's static
// invitation template is sent instead. Every other message (sign-up code, password reset) is left to the pool.
export async function handler(
  event: CustomMessageTriggerEvent,
): Promise<CustomMessageTriggerEvent> {
  if (event.triggerSource !== 'CustomMessage_AdminCreateUser') {
    return event
  }
  try {
    const invitation = readInvitationClientMetadata(event.request.clientMetadata)
    const webAppUrl = pickWebAppOrigin(readEnv().WEB_APP_ORIGINS, invitation.webAppOrigin)
    const email = event.request.userAttributes.email ?? ''
    const message = buildInvitationEmail({
      ...invitation,
      codePlaceholder: event.request.codeParameter,
      signInUrl: buildSignInUrl(webAppUrl, email),
      usernamePlaceholder: event.request.usernameParameter ?? '{username}',
    })
    event.response.emailSubject = message.subject
    event.response.emailMessage = message.html
  } catch (error) {
    console.error('invitation email not built, the static template is sent', {
      error: error instanceof Error ? error.message : String(error),
    })
  }
  return event
}
