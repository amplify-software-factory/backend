/**
 * Tests for the storage-key check.
 *
 * The cases that matter are the ones that turn an `Asset.uri` into something a client controls: an absolute
 * URL (the tracking vector), a path escape, and a key in the wrong zone. The rest are shape.
 *
 * Pins what `readStorageKey` deliberately does NOT check as well as what it refuses.
 */
import { describe, expect, it } from 'vitest'
import { readStorageKey } from '../read-storage-key'

describe('readStorageKey', () => {
  it('accepts a key in its zone and trims it', () => {
    expect(readStorageKey('  profiles/abc/avatar.jpg  ', 'profiles')).toEqual({
      key: 'profiles/abc/avatar.jpg',
    })
  })

  it('accepts nested segments under the zone', () => {
    expect(readStorageKey('profiles/abc/2026/09/avatar.jpg', 'profiles')).toEqual({
      key: 'profiles/abc/2026/09/avatar.jpg',
    })
  })

  // client would make every surface rendering the record fetch a third party.
  it.each([
    ['an https URL', 'https://tracker.example/pixel.png'],
    ['an http URL', 'http://tracker.example/pixel.png'],
    ['a protocol-relative URL', '//tracker.example/pixel.png'],
    ['a data URL', 'data://whatever'],
  ])('refuses %s', (_label, value) => {
    expect(readStorageKey(value, 'profiles')).toEqual({
      problem: 'a storage key must be a relative key, not a URL or a path',
    })
  })

  it.each([
    ['an absolute path', '/profiles/abc/avatar.jpg'],
    ['a parent traversal', 'profiles/abc/../../secrets/key.pem'],
    ['a leading dot', './profiles/abc/avatar.jpg'],
    ['a backslash', 'profiles\\abc\\avatar.jpg'],
    ['an embedded space', 'profiles/abc/my avatar.jpg'],
  ])('refuses %s', (_label, value) => {
    expect(readStorageKey(value, 'profiles')).toEqual({
      problem: 'a storage key must be a relative key, not a URL or a path',
    })
  })

  // Crossing zones is the check that will matter most once a private zone exists — see the module's WARNING.
  it('refuses a key in another zone', () => {
    expect(readStorageKey('documents/abc/licence.pdf', 'profiles')).toEqual({
      problem: 'a storage key must sit under profiles/',
    })
  })

  it('refuses the bare zone with nothing under it', () => {
    expect(readStorageKey('profiles/', 'profiles')).toEqual({
      problem: 'a storage key must sit under profiles/',
    })
  })

  it('refuses a zone name used as a filename prefix', () => {
    expect(readStorageKey('profilesabc/avatar.jpg', 'profiles')).toEqual({
      problem: 'a storage key must sit under profiles/',
    })
  })

  it.each([
    ['empty', ''],
    ['whitespace only', '   '],
  ])('refuses %s', (_label, value) => {
    expect(readStorageKey(value, 'profiles')).toEqual({
      problem: 'a storage key cannot be empty',
    })
  })
})
