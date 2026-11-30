import { describe, expect, it } from 'vitest'
import { readFieldName } from '../read-field-name'

/**
 * The first case is the one that matters, and it is written from the deployed resolver rather than from the
 * SDK's types. Every handler test in this repo hand-builds an event with an `info` object, which is a shape
 * Amplify's generated pipeline resolver never sends — so the whole suite passed while every custom mutation
 * failed in main with `Cannot read properties of undefined (reading 'fieldName')`.
 *
 * `read-field-name.ts` carries the payload verbatim and the account of how it got past four gates.
 */
describe('readFieldName', () => {
  it('reads the top-level fieldName Amplify actually sends', () => {
    const event = {
      arguments: { displayName: 'Bob' },
      fieldName: 'setDisplayName',
      identity: { sub: 'user-1' },
      prev: null,
      request: { headers: {} },
      source: null,
      typeName: 'Mutation',
    }

    expect(readFieldName(event, 'manage-account')).toBe('setDisplayName')
  })

  it('still reads the nested form the SDK type promises', () => {
    // A direct Lambda resolver configured to send the full context would look like this, and the existing
    // handler fixtures do too — accepted so neither can break silently.
    expect(readFieldName({ info: { fieldName: 'claimUsername' } }, 'manage-account')).toBe(
      'claimUsername',
    )
  })

  it('prefers the top-level field when both are present', () => {
    const event = { fieldName: 'setBio', info: { fieldName: 'setDisplayName' } }

    expect(readFieldName(event, 'manage-account')).toBe('setBio')
  })

  it.each([
    ['no field name at all', {}],
    ['an empty top-level field name', { fieldName: '' }],
    ['an empty nested field name', { info: { fieldName: '' } }],
    ['a non-string field name', { fieldName: 42 }],
    ['null', null],
    ['a string', 'setDisplayName'],
  ])('throws, naming the Lambda, for %s', (_label, event) => {
    // Thrown rather than defaulted: routing to whichever operation sorts first would run the wrong mutation
    // against a real account.
    expect(() => readFieldName(event, 'manage-organization')).toThrow('manage-organization')
  })
})
