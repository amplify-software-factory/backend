/**
 * Tests for the ensure-user-record environment: every variable is required, so a missing one fails at cold start.
 */
import { describe } from 'vitest'
import { describeEnvModule } from '../../shared/__tests__/env-module-harness'

describe('ensure-user-record environment', () =>
  describeEnvModule({
    lambda: 'ensure-user-record',
    load: () => import('../env'),
    valid: {
      AUDIT_LOG_TABLE_NAME: 'AuditLog-x',
      AUTH_IDENTITY_TABLE_NAME: 'AuthIdentity-x',
      COGNITO_USER_POOL_ID: 'eu-west-1_x',
      ENVIRONMENT: 'main',
      ORGANIZATION_MEMBERSHIP_TABLE_NAME: 'OrganizationMembership-x',
      ORGANIZATION_TABLE_NAME: 'Organization-x',
      USER_TABLE_NAME: 'User-x',
    },
  }))
