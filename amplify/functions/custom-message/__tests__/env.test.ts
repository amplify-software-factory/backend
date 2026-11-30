/**
 * Tests for the custom-message environment. The web app origins are optional: unset means the static template, and the
 * handler must never throw, so the reader must not fail on an absent value.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { readEnv } from '../env'

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('custom-message environment', () => {
  it('reads the web app origins when they are set', () => {
    vi.stubEnv('WEB_APP_ORIGINS', 'https://app.example.com https://staging.example.com')
    expect(readEnv().WEB_APP_ORIGINS).toBe('https://app.example.com https://staging.example.com')
  })

  it('reads no origins when the variable is unset', () => {
    vi.stubEnv('WEB_APP_ORIGINS', undefined as unknown as string)
    expect(readEnv().WEB_APP_ORIGINS).toBeUndefined()
  })
})
