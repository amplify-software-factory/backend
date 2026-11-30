/**
 * Tests for every linkability decision.
 *
 * `AdminLinkProviderForUser` lets one identity sign in as an existing user, and an account holds a
 * inverts, and none of them is visible from the outside — a wrong answer here produces a successful
 * sign-in, not an error.
 *
 * The named attacks each have a test: the untrusted provider, the pre-hijack, the disabled account in its
 */

import { describe, expect, it } from 'vitest'
import {
  getLinkRefusal,
  isLinkableEmail,
  type LinkDestination,
  readFederatedIdentity,
} from '../link-policy'

function destination(overrides: Partial<LinkDestination> = {}): LinkDestination {
  return {
    emailVerified: true,
    enabled: true,
    groups: [],
    hasFederatedIdentity: false,
    status: 'CONFIRMED',
    ...overrides,
  }
}

describe('readFederatedIdentity', () => {
  it('reads a Google identity', () => {
    expect(readFederatedIdentity('Google_1234567890')).toEqual({
      providerName: 'Google',
      providerSubject: '1234567890',
    })
  })

  it('keeps an Apple subject whole, underscores and dots included', () => {
    expect(readFederatedIdentity('SignInWithApple_000123.abc_xyz')).toEqual({
      providerName: 'SignInWithApple',
      providerSubject: '000123.abc_xyz',
    })
  })

  it('refuses a provider that is not on the allowlist', () => {
    // The takeover: an attacker registers a victim's address at an IdP nobody vetted, and a parse-and-trust
    // implementation links them straight into the victim's account.
    expect(readFederatedIdentity('Facebook_1234567890')).toBeUndefined()
    expect(readFederatedIdentity('MyCorpOidc_1234567890')).toBeUndefined()
  })

  it('is not fooled by a provider name that merely starts the same way', () => {
    expect(readFederatedIdentity('GoogleEvil_1234')).toBeUndefined()
  })

  it('refuses a username with no subject', () => {
    expect(readFederatedIdentity('Google_')).toBeUndefined()
  })

  it('refuses a username with no separator', () => {
    expect(readFederatedIdentity('Google')).toBeUndefined()
  })

  it('refuses an empty username', () => {
    expect(readFederatedIdentity('')).toBeUndefined()
  })
})

describe('isLinkableEmail', () => {
  it('accepts a verified ordinary address', () => {
    expect(isLinkableEmail('someone@example.com', 'true')).toBe(true)
  })

  it('refuses an unverified address', () => {
    // A provider supplying an address is not the same as a provider verifying it.
    expect(isLinkableEmail('someone@example.com', 'false')).toBe(false)
  })

  it('refuses when the verified flag is absent', () => {
    // This is the state when a provider's attributeMapping does not map email_verified. Failing closed
    // means duplicate accounts; failing open would mean linking on an unproven claim.
    expect(isLinkableEmail('someone@example.com', undefined)).toBe(false)
  })

  it('refuses a boolean-looking value that is not the string true', () => {
    expect(isLinkableEmail('someone@example.com', 'True')).toBe(false)
    expect(isLinkableEmail('someone@example.com', '1')).toBe(false)
  })

  it('refuses an address containing a quote, which could break the ListUsers filter', () => {
    expect(isLinkableEmail('a"b@example.com', 'true')).toBe(false)
    expect(isLinkableEmail("a'b@example.com", 'true')).toBe(false)
    expect(isLinkableEmail('a\\b@example.com', 'true')).toBe(false)
  })

  it('refuses an address with whitespace', () => {
    expect(isLinkableEmail('a b@example.com', 'true')).toBe(false)
  })

  it('refuses something that is not an address at all', () => {
    expect(isLinkableEmail('not-an-address', 'true')).toBe(false)
    expect(isLinkableEmail('a@b', 'true')).toBe(false)
    expect(isLinkableEmail('', 'true')).toBe(false)
  })

  it('refuses when there is no address', () => {
    expect(isLinkableEmail(undefined, 'true')).toBe(false)
  })
})

describe('getLinkRefusal', () => {
  it('allows a confirmed, enabled, verified, native, non-staff account', () => {
    expect(getLinkRefusal(destination())).toBeUndefined()
  })

  it('refuses an unconfirmed account, which is the pre-hijack', () => {
    // Cognito enforces alias uniqueness only among confirmed users, so an attacker can register somebody
    // else's address, never confirm, and wait to be linked into.
    expect(getLinkRefusal(destination({ status: 'UNCONFIRMED' }))).toBe('DESTINATION_NOT_CONFIRMED')
  })

  it('refuses an account awaiting a forced password reset', () => {
    expect(getLinkRefusal(destination({ status: 'FORCE_CHANGE_PASSWORD' }))).toBe(
      'DESTINATION_NOT_CONFIRMED',
    )
  })

  it('refuses a disabled account', () => {
    expect(getLinkRefusal(destination({ enabled: false }))).toBe('DESTINATION_DISABLED')
  })

  it('refuses an account whose own email was never verified', () => {
    expect(getLinkRefusal(destination({ emailVerified: false }))).toBe(
      'DESTINATION_EMAIL_UNVERIFIED',
    )
  })

  it('refuses an account that is itself federated', () => {
    // Cognito rejects an external destination, so attempting it yields a swallowed error and a silent
    // duplicate — the Apple-then-Google case the reference implementation never tested.
    expect(getLinkRefusal(destination({ hasFederatedIdentity: true }))).toBe(
      'DESTINATION_ALREADY_FEDERATED',
    )
  })

  it.each(['admin', 'moderator', 'support'])('refuses a %s account', (group) => {
    expect(getLinkRefusal(destination({ groups: [group] }))).toBe('DESTINATION_IS_STAFF')
  })

  it('refuses staff even when the group sits beside ordinary ones', () => {
    expect(getLinkRefusal(destination({ groups: ['organization', 'support'] }))).toBe(
      'DESTINATION_IS_STAFF',
    )
  })

  it('allows an organization, which is not staff', () => {
    expect(getLinkRefusal(destination({ groups: ['organization'] }))).toBeUndefined()
  })
})
