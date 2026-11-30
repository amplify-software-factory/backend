/**
 * Tests for the manage-legal-acceptance environment: the deployment name and the one table this function writes.
 */
import { describe } from 'vitest'
import { describeEnvModule } from '../../shared/__tests__/env-module-harness'

describe('manage-legal-acceptance environment', () =>
  describeEnvModule({
    lambda: 'manage-legal-acceptance',
    load: () => import('../env'),
    valid: { ENVIRONMENT: 'main', LEGAL_ACCEPTANCE_TABLE_NAME: 'LegalAcceptance-x' },
  }))
