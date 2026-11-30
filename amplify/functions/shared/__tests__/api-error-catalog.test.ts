/**
 * The catalog is a wire contract: every code well-formed and documented, and `retryable` consistent with its
 * category so a caller's coarse branch never contradicts the code's own answer.
 */
import { describe, expect, it } from 'vitest'
import { API_ERRORS, type ApiErrorCategory } from '../api-error-catalog'

const NEVER_RETRYABLE: readonly ApiErrorCategory[] = [
  'INVALID_ARGUMENT',
  'NOT_FOUND',
  'PERMISSION_DENIED',
  'UNAUTHENTICATED',
]
const ALWAYS_RETRYABLE: readonly ApiErrorCategory[] = ['INTERNAL', 'RATE_LIMITED', 'UNAVAILABLE']
const FORBIDDEN_WORDS = /\b(session|stream|show|private|18\+)\b/i

describe('API_ERRORS', () => {
  const entries = Object.entries(API_ERRORS)

  it.each(entries)('%s is UPPER_SNAKE with a sentence and a hint', (code, definition) => {
    expect(code).toMatch(/^[A-Z][A-Z0-9]*(_[A-Z0-9]+)+$|^[A-Z]+$/)
    expect(definition.message).toMatch(/^[A-Z].*\.$/)
    expect(definition.hint.length).toBeGreaterThan(0)
  })

  it.each(entries)('%s has a retryable flag consistent with its category', (_code, definition) => {
    if (NEVER_RETRYABLE.includes(definition.category)) {
      expect(definition.retryable).toBe(false)
    }
    if (ALWAYS_RETRYABLE.includes(definition.category)) {
      expect(definition.retryable).toBe(true)
    }
  })

  it.each(entries)('%s keeps the words product.md forbids out of its text', (_code, definition) => {
    expect(definition.message).not.toMatch(FORBIDDEN_WORDS)
    expect(definition.hint).not.toMatch(FORBIDDEN_WORDS)
  })

  it('never reuses one message for two codes', () => {
    const messages = entries.map(([, definition]) => definition.message)
    expect(new Set(messages).size).toBe(messages.length)
  })
})
