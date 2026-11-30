/**
 * Tests for the viewer country the CDN header gives. It is coarse and derived server-side, so anything that is not
 * two letters is dropped rather than stored.
 */
import { describe, expect, it } from 'vitest'
import { readViewerCountry } from '../read-viewer-country'

describe('readViewerCountry', () => {
  it('returns the two-letter country in upper case', () => {
    expect(readViewerCountry({ 'cloudfront-viewer-country': 'de' })).toBe('DE')
    expect(readViewerCountry({ 'cloudfront-viewer-country': 'CN' })).toBe('CN')
  })

  it('returns undefined when the header is absent', () => {
    expect(readViewerCountry({})).toBeUndefined()
  })

  it('returns undefined for anything that is not exactly two letters', () => {
    expect(readViewerCountry({ 'cloudfront-viewer-country': '' })).toBeUndefined()
    expect(readViewerCountry({ 'cloudfront-viewer-country': 'D' })).toBeUndefined()
    expect(readViewerCountry({ 'cloudfront-viewer-country': 'DEU' })).toBeUndefined()
    expect(readViewerCountry({ 'cloudfront-viewer-country': '1.2.3.4' })).toBeUndefined()
    expect(readViewerCountry({ 'cloudfront-viewer-country': 'D!' })).toBeUndefined()
  })
})
