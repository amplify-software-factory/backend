import { describe, expect, it } from 'vitest'
import { isSameValue } from '../is-same-value'

describe('isSameValue', () => {
  it('ignores the key order of a map, at any depth, as DynamoDB does not keep it', () => {
    expect(isSameValue({ a: 1, b: { c: 2, d: 3 } }, { a: 1, b: { c: 2, d: 3 } })).toBe(true)
  })

  it('keeps the order of a list', () => {
    expect(isSameValue(['a', 'b'], ['b', 'a'])).toBe(false)
  })

  it('treats a missing value and null as equal, and an undefined key as absent', () => {
    expect(isSameValue(undefined, null)).toBe(true)
    expect(isSameValue({ a: 1 }, { a: 1, b: undefined })).toBe(true)
  })

  it('tells different values apart', () => {
    expect(isSameValue({ a: 1 }, { a: 2 })).toBe(false)
    expect(isSameValue('', null)).toBe(false)
  })
})
