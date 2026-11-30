import { describe, expect, it } from 'vitest'
import { readOptions } from '../options.mts'

describe('readOptions', () => {
  it('defaults to main with every suite', () => {
    expect(readOptions([])).toEqual({
      confirmProd: false,
      keep: false,
      list: false,
      names: [],
      target: 'main',
    })
  })

  it('reads suite names, flags and a target', () => {
    expect(readOptions(['account', '--keep', '--target', 'sandbox', 'onboarding'])).toMatchObject({
      keep: true,
      names: ['account', 'onboarding'],
      target: 'sandbox',
    })
  })

  it('refuses an unknown option and an unknown target', () => {
    expect(() => readOptions(['--nope'])).toThrow('unknown option --nope')
    expect(() => readOptions(['--target', 'staging'])).toThrow('not staging')
    expect(() => readOptions(['--target'])).toThrow('not undefined')
  })
})
