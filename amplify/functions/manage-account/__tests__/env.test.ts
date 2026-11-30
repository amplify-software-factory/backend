/**
 * Tests for the manage-account environment: the deployment name and the one table it reads and updates.
 */
import { describe } from 'vitest'
import { describeEnvModule } from '../../shared/__tests__/env-module-harness'

describe('manage-account environment', () =>
  describeEnvModule({
    lambda: 'manage-account',
    load: () => import('../env'),
    valid: { ENVIRONMENT: 'main', USER_TABLE_NAME: 'User-x' },
  }))
