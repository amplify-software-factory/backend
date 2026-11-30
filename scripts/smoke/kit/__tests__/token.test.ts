import { describe, expect, it } from 'vitest'
import { readSubject } from '../token.mts'

const token = (claims: object) => `h.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.s`

describe('readSubject', () => {
  it('returns the sub claim', () => {
    expect(readSubject(token({ sub: 'abc-123' }))).toBe('abc-123')
  })

  it('refuses a token without a payload or a sub', () => {
    expect(() => readSubject('nope')).toThrow('not a JWT')
    expect(() => readSubject(token({ email: 'x' }))).toThrow('no sub')
  })
})
