/**
 * Tests for the enum guard. Every policy reads its enum input through it, so a value outside the list, or a value
 * that is not a string at all, must be refused.
 */
import { describe, expect, it } from 'vitest'
import { isOneOf } from '../is-one-of'

const THEME_MODES = ['dark', 'light', 'system'] as const

describe('isOneOf', () => {
  it('accepts a member of the list', () => {
    expect(isOneOf(THEME_MODES, 'dark')).toBe(true)
  })

  it('refuses a string outside the list, including a different case', () => {
    expect(isOneOf(THEME_MODES, 'Dark')).toBe(false)
    expect(isOneOf(THEME_MODES, '')).toBe(false)
  })

  it('refuses a value that is not a string, even when it stringifies to a member', () => {
    expect(isOneOf(THEME_MODES, undefined)).toBe(false)
    expect(isOneOf(THEME_MODES, null)).toBe(false)
    expect(isOneOf(THEME_MODES, ['dark'])).toBe(false)
    expect(isOneOf(THEME_MODES, 1)).toBe(false)
  })
})
