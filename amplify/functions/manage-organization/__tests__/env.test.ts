/**
 * Tests for the manage-organization environment: every table and the user pool the actions reach.
 */
import { describe } from 'vitest'
import { describeEnvModule } from '../../shared/__tests__/env-module-harness'

describe('manage-organization environment', () =>
  describeEnvModule({
    lambda: 'manage-organization',
    load: () => import('../env'),
    valid: {
      AUDIT_LOG_TABLE_NAME: 'AuditLog-x',
      COGNITO_USER_POOL_ID: 'eu-west-1_x',
      ENVIRONMENT: 'main',
      ORGANIZATION_MEMBERSHIP_TABLE_NAME: 'OrganizationMembership-x',
      ORGANIZATION_ROLE_TABLE_NAME: 'OrganizationRole-x',
      ORGANIZATION_TABLE_NAME: 'Organization-x',
      USER_TABLE_NAME: 'User-x',
    },
  }))
