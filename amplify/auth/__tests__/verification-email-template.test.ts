/**
 * Tests for the code email. Cognito replaces `{####}` with the code, so the placeholder must reach the HTML exactly
 * once, and the subject must name the product.
 */
import { describe, expect, it } from 'vitest'
import { EMAIL_BRAND } from '../email-brand'
import { verificationEmailSubject, verificationEmailTemplate } from '../verification-email-template'

describe('verification email template', () => {
  it('carries the Cognito code placeholder exactly once', () => {
    expect(verificationEmailTemplate.split('{####}')).toHaveLength(2)
  })

  it('is an HTML document in English', () => {
    expect(verificationEmailTemplate.startsWith('<!doctype html>')).toBe(true)
    expect(verificationEmailTemplate).toContain('<html lang="en">')
  })

  it('names the product in the subject', () => {
    expect(verificationEmailSubject).toContain(EMAIL_BRAND.productName)
  })
})
