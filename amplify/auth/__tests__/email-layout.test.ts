/**
 * Tests for the escaping that every auth email relies on. Text is escaped once, where it is written into the frame,
 * so a name or a sentence can never inject markup into the message.
 */
import { describe, expect, it } from 'vitest'
import { buildEmailLayout, escapeHtml } from '../email-layout'

describe('escapeHtml', () => {
  it('escapes the five characters that can open markup or end an attribute', () => {
    expect(escapeHtml(`&<>"'`)).toBe('&amp;&lt;&gt;&quot;&#39;')
  })

  it('escapes the ampersand first, so an entity is not escaped twice', () => {
    expect(escapeHtml('&lt;')).toBe('&amp;lt;')
  })

  it('leaves plain text unchanged', () => {
    expect(escapeHtml('Ada Lovelace 42')).toBe('Ada Lovelace 42')
  })
})

describe('buildEmailLayout', () => {
  it('writes the language, the heading and the body it is given without escaping it again', () => {
    const html = buildEmailLayout({
      bodyHtml: '<p>Already escaped &amp; kept</p>',
      eyebrow: 'Verification',
      footerHtml: 'Footer',
      heading: 'Your code',
      lang: 'en',
      preheader: 'Preheader',
    })

    expect(html.startsWith('<!doctype html>')).toBe(true)
    expect(html).toContain('<html lang="en">')
    expect(html).toContain('Your code')
    expect(html).toContain('<p>Already escaped &amp; kept</p>')
  })
})
