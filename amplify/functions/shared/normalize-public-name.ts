import { projectConfig } from '../../config/project-config'

/**
 * Names other people see (a person's full name, a member's name, an organization's name): cleaned the same way,
 * and refused when they trade on the platform's name.
 *
 * Normalising is the security control. A scammer who can call themselves *"<product> Support"* does not need to
 * forge `accountType`, because most people read the name rather than the chrome. A plain `toLowerCase()` check is
 * easy to bypass, so each step closes one bypass:
 * - NFKC: `Ｓｕｐｐｏｒｔ`, fullwidth Latin, which looks identical rendered.
 * - Strip zero-width and joiners: `Help\u200bDesk`, which renders as one word.
 * - Collapse whitespace: `Support  Team`, and tab or newline separators.
 * - Lowercase, then trim: the ordinary case.
 *
 * WARNING: **this is not a confusable-glyph check and does not claim to be.** Cyrillic `о` for Latin `o`
 * defeats it, as does `0fficial`. A full homoglyph table is its own piece of work. Do not read the presence of
 * this module as "impersonation is handled".
 */

// Substring, not exact: "Official <product>" is the same impersonation as "<product>". A real user who shares the
// product name is refused; support accepts that cost.
// The list is a floor, not the answer. Review it before launch, because accounts will hold these names.
// TODO(brand): add the Chinese-language form of the product name, once it is chosen.
const RESERVED_FRAGMENTS: readonly string[] = [
  projectConfig.displayName.toLowerCase(),
  'admin',
  'moderator',
  'official',
  'support team',
  'customer service',
  'help desk',
  'helpdesk',
]

/** Zero-width and directional characters that render as nothing. Each is a way to hide a word boundary. */
const INVISIBLE_CHARACTERS = /[\u00ad\u200b-\u200f\u2028\u2029\u202a-\u202e\u2060-\u2064\ufeff]/g

/** Any run of whitespace, including tabs and newlines a single-line field should never have held. */
const WHITESPACE_RUN = /\s+/g

/**
 * The **storable** form of a name — every fold except lowercasing, so the caller's own casing survives.
 *
 * This is what a record keeps and a screen renders. Order matters and is not arbitrary: invisibles go
 * **before** whitespace collapsing, or a zero-width space between two spaces would survive as a visible gap;
 * NFKC goes first so fullwidth characters are folded before anything measures them.
 *
 * A write path stores this and compares `normalizePublicName` — two returns from one chain, which is the
 * point. Cleaning the rendered form separately is how the stored name and its index key drift apart.
 */
export function cleanPublicName(name: string): string {
  return name
    .normalize('NFKC')
    .replace(INVISIBLE_CHARACTERS, '')
    .replace(WHITESPACE_RUN, ' ')
    .trim()
}

/**
 * Whether a name contains a reserved fragment. It normalises the raw name itself rather than trusting the
 * caller to, because a caller who forgets bypasses the whole check.
 */
export function isReservedPublicName(name: string): boolean {
  const normalized = normalizePublicName(name)

  return RESERVED_FRAGMENTS.some((fragment) => normalized.includes(fragment))
}

/**
 * The **comparable** form — `cleanPublicName` lowercased. What a uniqueness index stores as its key and what
 * a reserved check reads. Never rendered: it is a key, not a name.
 */
export function normalizePublicName(name: string): string {
  return cleanPublicName(name).toLowerCase()
}
