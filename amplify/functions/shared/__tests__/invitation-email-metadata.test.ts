/**
 * Tests for the invitation context that travels through Cognito's ClientMetadata. The trigger reads it back, so the
 * round trip must keep the values, and anything missing or oversized must fall back to a safe default.
 */
import { describe, expect, it } from 'vitest'
import {
  type InvitationEmailContext,
  readInvitationClientMetadata,
  toInvitationClientMetadata,
} from '../invitation-email-metadata'

const CONTEXT: InvitationEmailContext = {
  inviterName: 'Ada',
  locale: 'zh-Hans',
  organizationName: 'Acme',
  webAppOrigin: 'https://app.example.com',
}

describe('invitation email metadata', () => {
  it('keeps every value through to-metadata and back', () => {
    expect(readInvitationClientMetadata(toInvitationClientMetadata(CONTEXT))).toEqual(CONTEXT)
  })

  it('falls back to English for a locale it does not list', () => {
    expect(readInvitationClientMetadata({ locale: 'fr' }).locale).toBe('en')
    expect(readInvitationClientMetadata(undefined).locale).toBe('en')
  })

  it('reads missing names as empty and an absent origin as empty', () => {
    expect(readInvitationClientMetadata(undefined)).toEqual({
      inviterName: '',
      locale: 'en',
      organizationName: '',
      webAppOrigin: '',
    })
  })

  it('trims names and cuts them to 120 characters', () => {
    const long = `  ${'x'.repeat(200)}  `
    const read = readInvitationClientMetadata({ inviterName: long, organizationName: '  Acme  ' })
    expect(read.inviterName).toHaveLength(120)
    expect(read.organizationName).toBe('Acme')
  })
})
