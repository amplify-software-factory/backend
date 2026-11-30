/**
 * Tests for the one env parser. A Lambda that starts with a missing or malformed variable must fail with the same
 * message every time, and the failure must name the Lambda.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { parseEnv } from '../parse-env'

const schema = z.object({
  TEST_TABLE_NAME: z.string().min(1),
  TEST_WEBHOOK_SECRET: z.string().startsWith('whsec_'),
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

describe('parseEnv', () => {
  it('returns the parsed values when every variable is valid', () => {
    vi.stubEnv('TEST_TABLE_NAME', 'users')
    vi.stubEnv('TEST_WEBHOOK_SECRET', 'whsec_123')

    expect(parseEnv(schema, 'test-lambda')).toEqual({
      TEST_TABLE_NAME: 'users',
      TEST_WEBHOOK_SECRET: 'whsec_123',
    })
  })

  it('throws a message that names the Lambda when a variable is missing', () => {
    vi.stubEnv('TEST_WEBHOOK_SECRET', 'whsec_123')
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})

    expect(() => parseEnv(schema, 'test-lambda')).toThrow('Invalid test-lambda environment')
    expect(logged).toHaveBeenCalledWith('Invalid test-lambda environment', expect.anything())
  })

  it('throws when a variable has the wrong shape', () => {
    vi.stubEnv('TEST_TABLE_NAME', 'users')
    vi.stubEnv('TEST_WEBHOOK_SECRET', 'sk_123')
    vi.spyOn(console, 'error').mockImplementation(() => {})

    expect(() => parseEnv(schema, 'test-lambda')).toThrow('Invalid test-lambda environment')
  })
})
