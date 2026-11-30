/**
 * Shared cases for a Lambda's `env.ts`. The module parses `process.env` once, when it is first imported, so each case
 * resets the module cache and sets the variables before importing it again. A variable set to an empty string fails
 * every `min(1)` and `startsWith` rule, so it stands in for a missing one.
 */
import { afterEach, expect, it, vi } from 'vitest'

interface EnvModuleCase {
  lambda: string
  load: () => Promise<unknown>
  valid: Readonly<Record<string, string>>
}

export function describeEnvModule(testCase: EnvModuleCase): void {
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
    vi.resetModules()
  })

  it('loads when every variable is set', async () => {
    for (const [name, value] of Object.entries(testCase.valid)) {
      vi.stubEnv(name, value)
    }
    await expect(testCase.load()).resolves.toBeDefined()
  })

  it.each(Object.keys(testCase.valid))('refuses to load when %s is missing', async (missing) => {
    for (const [name, value] of Object.entries(testCase.valid)) {
      vi.stubEnv(name, name === missing ? '' : value)
    }
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.resetModules()
    await expect(testCase.load()).rejects.toThrow(`Invalid ${testCase.lambda} environment`)
  })
}
