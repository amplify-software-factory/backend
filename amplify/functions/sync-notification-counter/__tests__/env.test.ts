/**
 * Tests for the sync-notification-counter environment: the deployment name and the one table it updates.
 */
import { describe } from 'vitest'
import { describeEnvModule } from '../../shared/__tests__/env-module-harness'

describe('sync-notification-counter environment', () =>
  describeEnvModule({
    lambda: 'sync-notification-counter',
    load: () => import('../env'),
    valid: { ENVIRONMENT: 'main', USER_TABLE_NAME: 'User-x' },
  }))
