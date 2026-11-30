/**
 * Tests for the document type a consent action records. Only the document types the platform records are accepted.
 */
import { describe, expect, it } from 'vitest'
import { ApiError } from '../../shared/api-error'
import { readDocumentType } from '../legal-policy'

const refusedWith = (read: () => unknown): string | null => {
  try {
    read()
    return null
  } catch (error) {
    return error instanceof ApiError ? error.code : null
  }
}

describe('readDocumentType', () => {
  it('accepts a known document type', () => {
    expect(readDocumentType(' TERMS_OF_USE ')).toBe('TERMS_OF_USE')
  })

  it('refuses an unknown document type with LEGAL_DOCUMENT_UNKNOWN', () => {
    expect(refusedWith(() => readDocumentType('COOKIE_POLICY'))).toBe('LEGAL_DOCUMENT_UNKNOWN')
  })

  it('refuses a missing document type with ARGUMENT_REQUIRED', () => {
    expect(refusedWith(() => readDocumentType('  '))).toBe('ARGUMENT_REQUIRED')
    expect(refusedWith(() => readDocumentType(undefined))).toBe('ARGUMENT_REQUIRED')
  })
})
