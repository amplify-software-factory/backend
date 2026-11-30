import { describe, expect, it } from 'vitest'
import { type Outputs, refusalFor } from '../target.mts'

const outputs = (id: string): Outputs => ({
  auth: {
    aws_region: 'us-east-1',
    identity_pool_id: `identity-${id}`,
    user_pool_client_id: `client-${id}`,
    user_pool_id: `pool-${id}`,
  },
  data: { url: `https://${id}.example.com/graphql` },
  storage: { aws_region: 'us-east-1', bucket_name: `${id}-bucket` },
})

describe('refusalFor', () => {
  it('allows main when prod is a different stack, or was never deployed', () => {
    expect(refusalFor('main', outputs('m'), { main: outputs('m'), prod: outputs('p') })).toBeNull()
    expect(refusalFor('main', outputs('m'), { main: outputs('m'), prod: null })).toBeNull()
  })

  it('refuses main when either the url or the user pool matches prod', () => {
    const sameUrl = { ...outputs('p'), data: outputs('m').data }
    const samePool = { ...outputs('p'), auth: outputs('m').auth }
    for (const prod of [sameUrl, samePool]) {
      expect(refusalFor('main', outputs('m'), { main: outputs('m'), prod })).toMatch(/prod/)
    }
  })

  it('refuses a sandbox that is main or prod', () => {
    expect(refusalFor('sandbox', outputs('s'), { main: outputs('m'), prod: null })).toBeNull()
    expect(refusalFor('sandbox', outputs('m'), { main: outputs('m'), prod: null })).toMatch(/main/)
    expect(refusalFor('sandbox', outputs('p'), { main: null, prod: outputs('p') })).toMatch(/prod/)
  })
})
