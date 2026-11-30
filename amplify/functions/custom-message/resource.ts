import { defineFunction } from '@aws-amplify/backend'
import { webAppConfig } from '../../config/web-app-config'

// A Cognito trigger, so it lives in the auth stack and must touch no table (an auth→data edge closes a
// CloudFormation cycle, see `auth/resource.ts`). It only builds strings. 5 s is Cognito's limit for a trigger.
export const customMessage = defineFunction({
  entry: './handler.ts',
  environment: { WEB_APP_ORIGINS: webAppConfig.origins },
  name: 'custom-message',
  resourceGroupName: 'auth',
  timeoutSeconds: 5,
})
