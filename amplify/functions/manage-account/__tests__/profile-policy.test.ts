/**
 * Tests for the pure validation the profile action relies on. The handler test covers the write path end to end.
 */
import { describe, expect, it } from 'vitest'
import { readJobTitle, readPhoneNumber, readPreferredLanguage } from '../profile-policy'

describe('readPhoneNumber', () => {
  it('accepts E.164 and strips spaces', () => {
    expect(readPhoneNumber('+86 138 0013 8000')).toBe('+8613800138000')
  })

  it('returns an empty string unchanged, so it can clear the number', () => {
    expect(readPhoneNumber('')).toBe('')
  })

  it.each(['13800138000', '+0123456789', '+12', 'call me'])('refuses %s', (raw) => {
    expect(() => readPhoneNumber(raw)).toThrow()
  })
})

describe('readJobTitle', () => {
  it('trims the title', () => {
    expect(readJobTitle('  Head of Sales  ')).toBe('Head of Sales')
  })

  it('accepts exactly the limit', () => {
    expect(readJobTitle('x'.repeat(100))).toHaveLength(100)
  })
})

describe('readPreferredLanguage', () => {
  it.each(['en', 'zh-Hans'])('accepts %s', (tag) => {
    expect(readPreferredLanguage(tag)).toBe(tag)
  })

  it.each(['EN', 'zh', 'zh-CN', ''])('refuses %s', (tag) => {
    expect(() => readPreferredLanguage(tag)).toThrow()
  })
})
