/**
 * Tests for reading Cognito's `identities` attribute into `AuthIdentity` rows.
 *
 * Two things are worth pinning. **The field-name trap** — inside Cognito's payload, `userId` is the
 * *provider's* subject, not the pool `sub`, and `AuthIdentity`'s JSDoc calls conflating them "the mistake
 * this model prevents". A regression there writes rows keyed on the wrong value, which nothing can find
 * again and which puts one account's identity under another's key.
 *
 * And **tolerance**: this runs on a Cognito trigger whose failure must not block a sign-in, so an
 * unexpected payload has to cost the audit row and nothing else.
 */

import { describe, expect, it } from 'vitest'
import { readAuthIdentityRows } from '../read-auth-identity-rows'

const CREATED_AT = '2026-08-30T12:00:00.000Z'

function read(identitiesAttribute: string | undefined) {
  return readAuthIdentityRows({
    createdAt: CREATED_AT,
    identitiesAttribute,
    userId: 'pool-sub-123',
  })
}

function cognitoIdentities(entries: unknown): string {
  return JSON.stringify(entries)
}

describe('readAuthIdentityRows', () => {
  it('reads a Google identity', () => {
    const rows = read(cognitoIdentities([{ providerName: 'Google', userId: '1234567890' }]))

    expect(rows).toEqual([
      {
        createdAt: CREATED_AT,
        id: 'GOOGLE#1234567890',
        provider: 'GOOGLE',
        providerSubject: '1234567890',
        userId: 'pool-sub-123',
      },
    ])
  })

  it('maps SignInWithApple to the APPLE enum value', () => {
    // Cognito's provider name and the schema's enum value are different vocabularies, and `id` is built
    // from the schema's.
    const rows = read(
      cognitoIdentities([{ providerName: 'SignInWithApple', userId: '001234.fed' }]),
    )

    expect(rows[0]?.provider).toBe('APPLE')
    expect(rows[0]?.id).toBe('APPLE#001234.fed')
  })

  it('never puts the provider subject in userId', () => {
    // The trap. Cognito's `userId` is the provider's subject; `AuthIdentity.userId` is the pool sub.
    const rows = read(cognitoIdentities([{ providerName: 'Google', userId: 'googles-own-id' }]))

    expect(rows[0]?.userId).toBe('pool-sub-123')
    expect(rows[0]?.providerSubject).toBe('googles-own-id')
  })

  it('reads more than one identity', () => {
    const rows = read(
      cognitoIdentities([
        { providerName: 'Google', userId: 'g-1' },
        { providerName: 'SignInWithApple', userId: 'a-1' },
      ]),
    )

    expect(rows.map((row) => row.id)).toEqual(['GOOGLE#g-1', 'APPLE#a-1'])
  })

  it('writes nothing for a native sign-up', () => {
    // No `identities` attribute at all. A native sign-in gets no row — the pool already holds the email.
    expect(read(undefined)).toEqual([])
  })

  it('skips a provider it does not recognise', () => {
    // Rather than guessing a prefix: `id` is built from it, and a wrong prefix is a row nothing can find.
    expect(read(cognitoIdentities([{ providerName: 'Facebook', userId: 'f-1' }]))).toEqual([])
  })

  it('keeps the recognised entries and drops the rest', () => {
    const rows = read(
      cognitoIdentities([
        { providerName: 'Facebook', userId: 'f-1' },
        { providerName: 'Google', userId: 'g-1' },
      ]),
    )

    expect(rows.map((row) => row.id)).toEqual(['GOOGLE#g-1'])
  })

  it('skips an entry with no subject', () => {
    expect(read(cognitoIdentities([{ providerName: 'Google' }]))).toEqual([])
  })

  it('skips an entry whose subject is not a string', () => {
    expect(read(cognitoIdentities([{ providerName: 'Google', userId: 12345 }]))).toEqual([])
  })

  it('returns nothing for unparseable JSON rather than throwing', () => {
    expect(read('not json at all')).toEqual([])
  })

  it('returns nothing when the payload is not an array', () => {
    expect(read(cognitoIdentities({ providerName: 'Google', userId: 'g-1' }))).toEqual([])
  })

  it('returns nothing for an empty array', () => {
    expect(read(cognitoIdentities([]))).toEqual([])
  })
})
