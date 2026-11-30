/**
 * **Every case here is a bypass rather than a formatting nicety.** The module exists because a scammer who can
 * call themselves *"<product> Support"* does not need to forge anything else, so each test names the specific
 * trick it closes and a failure means that trick is open again:
 *
 *   1. **Fullwidth and compatibility forms** — `Ｓｕｐｐｏｒｔ` renders identically to `Support` and a plain
 *      `toLowerCase()` compares them as different strings.
 *   2. **Invisible characters** — a zero-width space inside a word renders as nothing, so the name a person
 *      reads and the string a check reads are not the same name.
 *   3. **Whitespace** — doubled spaces, tabs and newlines in a field that should hold one line.
 *   4. **Substring, not equality** — a reserved fragment anywhere is the same con, which is the one design
 *      choice here a reader is most likely to think is a mistake.
 *
 * WARNING: **the last group asserts what this deliberately does NOT catch.** Cyrillic homoglyphs and digit
 * substitution pass, and those tests exist so nobody reads a green suite as "impersonation is handled".
 */
import { describe, expect, it } from 'vitest'
import { projectConfig } from '../../../config/project-config'
import {
  cleanPublicName,
  isReservedPublicName,
  normalizePublicName,
} from '../normalize-public-name'

const NAME = projectConfig.displayName
/** The product name in fullwidth Latin, which renders the same as the ASCII form. */
const FULLWIDTH_NAME = NAME.replace(/[!-~]/g, (character) =>
  String.fromCharCode(character.charCodeAt(0) + 0xfee0),
)

describe('cleanPublicName', () => {
  it('keeps the caller casing, because this is the form a screen renders', () => {
    expect(cleanPublicName('Anna WU')).toBe('Anna WU')
  })

  it.each([
    ['surrounding whitespace', '  Anna Wu  ', 'Anna Wu'],
    ['a doubled inner space', 'Anna  Wu', 'Anna Wu'],
    ['a tab separator', 'Anna\tWu', 'Anna Wu'],
    ['a newline separator', 'Anna\nWu', 'Anna Wu'],
    ['a zero-width space inside a word', 'An\u200bna', 'Anna'],
    ['a soft hyphen', 'An\u00adna', 'Anna'],
    ['a right-to-left override', 'Anna\u202eWu', 'AnnaWu'],
    ['fullwidth Latin', 'Ａｎｎａ', 'Anna'],
  ])('folds %s', (_label, input, expected) => {
    expect(cleanPublicName(input)).toBe(expected)
  })

  // Invisibles are stripped BEFORE whitespace is collapsed. Reversed, a zero-width space between two spaces
  // would survive as a visible double gap — which is the ordering bug this asserts against.
  it('collapses a gap that was only held open by an invisible character', () => {
    expect(cleanPublicName('Anna \u200b Wu')).toBe('Anna Wu')
  })

  it('returns empty for a name made only of invisibles', () => {
    expect(cleanPublicName('\u200b\u00ad\ufeff')).toBe('')
  })
})

describe('normalizePublicName', () => {
  it('is cleanPublicName lowercased', () => {
    expect(normalizePublicName('  Anna   WU  ')).toBe('anna wu')
  })

  // The property that makes it usable as an index key: two names that render the same fold to one key.
  it('folds two identical-looking names to the same key', () => {
    expect(normalizePublicName(FULLWIDTH_NAME)).toBe(normalizePublicName(NAME.toLowerCase()))
  })
})

describe('isReservedPublicName', () => {
  it.each([
    ['the bare platform name', NAME],
    ['a different case', NAME.toUpperCase()],
    ['a staff-sounding suffix', `${NAME} Support Team`],
    ['a staff-sounding prefix', `Official ${NAME}`],
    ['a role name', 'moderator'],
    ['a support surface', 'Customer Service'],
    ['a spaced variant of one word', 'help desk'],
    ['the unspaced variant', 'helpdesk'],
    ['fullwidth characters', FULLWIDTH_NAME],
    ['a zero-width space hiding the word', `${NAME.slice(0, 1)}\u200b${NAME.slice(1)}`],
    ['a doubled space inside a reserved phrase', `${NAME}  Support  Team`],
  ])('refuses %s', (_label, name) => {
    expect(isReservedPublicName(name)).toBe(true)
  })

  it.each([
    ['an ordinary name', 'Anna Wu'],
    ['a name that merely contains a common word', 'Rosanna Wu'],
    ['an empty string', ''],
    ['whitespace only', '   '],
  ])('allows %s', (_label, name) => {
    expect(isReservedPublicName(name)).toBe(false)
  })

  // Normalises its own input rather than trusting a caller to have done it, because a caller who forgets is
  // a caller who bypasses the whole check.
  it('refuses an already-normalised name too, so double-folding is safe', () => {
    expect(isReservedPublicName(normalizePublicName(FULLWIDTH_NAME))).toBe(true)
  })

  // ─── What this does NOT catch, asserted so a green suite cannot be misread ───
  //
  // WARNING: these passing is the documented limit of the module, not a bug to fix here. Closing them needs a
  // confusable-glyph table, which is its own piece of work — see the module's own WARNING.
  it.each([
    ['a Cyrillic homoglyph', 'Rozаn'],
    ['digit substitution', 'R0zan'],
    ['a letter swapped for a lookalike', 'Rozam'],
  ])('does not catch %s', (_label, name) => {
    expect(isReservedPublicName(name)).toBe(false)
  })
})
