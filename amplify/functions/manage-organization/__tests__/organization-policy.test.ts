/**
 * Tests for the argument rules the organization actions share. Each refusal is asserted by its catalog code, never by
 * the message text.
 */
import { describe, expect, it } from 'vitest'
import { projectConfig } from '../../../config/project-config'
import { ApiError } from '../../shared/api-error'
import {
  readDataResidencyRegion,
  readEmail,
  readMemberName,
  readOrganizationId,
  readOrganizationName,
  readSecurityPolicyChange,
  readWebsiteUrl,
} from '../organization-policy'

const refusedWith = (read: () => unknown): string | null => {
  try {
    read()
    return null
  } catch (error) {
    return error instanceof ApiError ? error.code : null
  }
}

describe('readMemberName', () => {
  it('cleans a valid full name', () => {
    expect(readMemberName('  Ada   Lovelace ')).toBe('Ada Lovelace')
  })

  it('refuses an empty name, a name over 50 characters, and a reserved name', () => {
    expect(refusedWith(() => readMemberName('   '))).toBe('ARGUMENT_REQUIRED')
    expect(refusedWith(() => readMemberName('a'.repeat(51)))).toBe('FULL_NAME_TOO_LONG')
    expect(refusedWith(() => readMemberName('Official Helper'))).toBe('FULL_NAME_RESERVED')
  })
})

describe('readOrganizationName', () => {
  it('accepts an ordinary name', () => {
    expect(readOrganizationName('Acme')).toBe('Acme')
  })

  it('refuses an empty name and a name that trades on the platform', () => {
    expect(refusedWith(() => readOrganizationName(''))).toBe('ARGUMENT_REQUIRED')
    expect(refusedWith(() => readOrganizationName(`${projectConfig.displayName} Ltd`))).toBe(
      'ORGANIZATION_NAME_RESERVED',
    )
  })
})

describe('readEmail', () => {
  it('trims and lowercases a valid address', () => {
    expect(readEmail('  Ada@Example.COM ')).toBe('ada@example.com')
  })

  it('refuses a value that is not an address', () => {
    expect(refusedWith(() => readEmail('not-an-email'))).toBe('ARGUMENT_INVALID')
    expect(refusedWith(() => readEmail(undefined))).toBe('ARGUMENT_INVALID')
  })
})

describe('readOrganizationId', () => {
  it('trims the id', () => {
    expect(readOrganizationId(' org-1 ')).toBe('org-1')
  })

  it('refuses a missing or blank id', () => {
    expect(refusedWith(() => readOrganizationId('  '))).toBe('ARGUMENT_REQUIRED')
    expect(refusedWith(() => readOrganizationId(null))).toBe('ARGUMENT_REQUIRED')
  })
})

describe('readDataResidencyRegion', () => {
  it('trims a region of up to 64 characters', () => {
    expect(readDataResidencyRegion(' eu-central ')).toBe('eu-central')
  })

  it('refuses an empty region, a region over 64 characters, and a value that is not text', () => {
    expect(refusedWith(() => readDataResidencyRegion('  '))).toBe('ARGUMENT_INVALID')
    expect(refusedWith(() => readDataResidencyRegion('r'.repeat(65)))).toBe('ARGUMENT_INVALID')
    expect(refusedWith(() => readDataResidencyRegion(7))).toBe('ARGUMENT_INVALID')
  })
})

describe('readSecurityPolicyChange', () => {
  it('refuses turning single sign-on on, and allows turning it off', () => {
    expect(refusedWith(() => readSecurityPolicyChange({ singleSignOnEnabled: true }))).toBe(
      'ORGANIZATION_SINGLE_SIGN_ON_NOT_AVAILABLE',
    )
    expect(readSecurityPolicyChange({ singleSignOnEnabled: false })).toEqual({
      singleSignOnEnabled: false,
    })
  })

  it('treats 0 minutes as clearing the sign-out window', () => {
    expect(readSecurityPolicyChange({ autoSignOutMinutes: 0 })).toEqual({
      autoSignOutMinutes: null,
    })
  })

  it('accepts 5 and 1440 minutes and refuses anything outside 5 to 1440', () => {
    expect(readSecurityPolicyChange({ autoSignOutMinutes: 5 })).toEqual({ autoSignOutMinutes: 5 })
    expect(readSecurityPolicyChange({ autoSignOutMinutes: 1440 })).toEqual({
      autoSignOutMinutes: 1440,
    })
    expect(refusedWith(() => readSecurityPolicyChange({ autoSignOutMinutes: 4 }))).toBe(
      'ARGUMENT_INVALID',
    )
    expect(refusedWith(() => readSecurityPolicyChange({ autoSignOutMinutes: 1441 }))).toBe(
      'ARGUMENT_INVALID',
    )
  })

  it('leaves null fields unchanged', () => {
    expect(readSecurityPolicyChange({ autoSignOutMinutes: null, twoFactorRequired: null })).toEqual(
      {},
    )
  })
})

describe('readWebsiteUrl', () => {
  it('returns undefined for an omitted or empty website', () => {
    expect(readWebsiteUrl(undefined)).toBeUndefined()
    expect(readWebsiteUrl('   ')).toBeUndefined()
  })

  it('accepts an http or https address', () => {
    expect(readWebsiteUrl(' https://acme.example.com ')).toBe('https://acme.example.com')
    expect(readWebsiteUrl('http://acme.example.com')).toBe('http://acme.example.com')
  })

  it('refuses a non-http scheme, text that is not a URL, a non-string, and an address over 200 characters', () => {
    expect(refusedWith(() => readWebsiteUrl('ftp://acme.example.com'))).toBe(
      'ORGANIZATION_WEBSITE_URL_INVALID',
    )
    expect(refusedWith(() => readWebsiteUrl('not a url'))).toBe('ORGANIZATION_WEBSITE_URL_INVALID')
    expect(refusedWith(() => readWebsiteUrl(42))).toBe('ORGANIZATION_WEBSITE_URL_INVALID')
    expect(refusedWith(() => readWebsiteUrl(`https://example.com/${'a'.repeat(200)}`))).toBe(
      'ORGANIZATION_WEBSITE_URL_INVALID',
    )
  })
})
