import { ENVIRONMENT } from './deploy-env'
import { projectConfig } from './project-config'

export const webAppConfig = {
  origins: projectConfig.webAppOrigins[ENVIRONMENT].join(' '),
}
