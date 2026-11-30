import { describe, expect, it, vi } from 'vitest'
import { setupGraphqlApi } from '../graphql-api-config'

describe('setupGraphqlApi', () => {
  it('limits the user-pool mode to exactly one app client, anchored at both ends', () => {
    const addPropertyOverride = vi.fn()

    setupGraphqlApi({ cfnGraphqlApi: { addPropertyOverride }, userPoolClientId: '7abc123' })

    expect(addPropertyOverride).toHaveBeenCalledExactlyOnceWith(
      'UserPoolConfig.AppIdClientRegex',
      '^7abc123$',
    )
  })
})
