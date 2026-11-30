/**
 * Refuse a storage key that is not a key, or not in the zone the caller was asked for.
 *
 * Pure: no SDK, no clock, no I/O. Shared by the write paths that accept a key from a client.
 *
 * A media field stores a relative storage key, never an absolute URL. A client that could put anything there could
 * pass `https://tracker.example/pixel.png`, and every screen rendering that field would fetch a third-party URL. So
 * the check is about keeping the field a key, not about the file.
 *
 * WARNING: this does not verify the caller owns the key, and cannot. `profiles/{entity_id}/*` resolves `{entity_id}`
 * to the identity-pool id, while the Lambda receives the user-pool `sub`, so the owner segment is unverifiable here.
 * That is survivable for `profiles/` because its files are public through the CDN anyway: naming somebody else's key
 * borrows their image, a nuisance rather than a disclosure. It stops holding the moment a key from a private zone
 * (`documents/`) reaches a mutation.
 *
 * TODO: close the owner half before any private-zone key is accepted. Either the upload goes through a Lambda that
 * mints the key itself, or the client passes its identity id and the Lambda resolves it.
 */

/** Anything that makes a string a URL or an escape rather than a relative key. */
const NOT_A_RELATIVE_KEY = /(:\/\/|^\/|^\.|\.\.|\\|\s)/

/**
 * The trimmed key, or a reason it was refused.
 *
 * Returns a reason rather than throwing so the caller decides how it surfaces — the organization routes
 * collect several problems, and a profile save reports one.
 */
export function readStorageKey(
  rawKey: string,
  zone: string,
): { key: string } | { problem: string } {
  const key = rawKey.trim()

  if (!key) {
    return { problem: 'a storage key cannot be empty' }
  }

  if (NOT_A_RELATIVE_KEY.test(key)) {
    // Named rather than described, because the mistake this catches most often is an honest one: a client
    // that already holds a signed URL and sends that instead of the key it was built from.
    return { problem: 'a storage key must be a relative key, not a URL or a path' }
  }

  // The zone plus at least one segment under it. `profiles/` alone is a prefix, not a file.
  if (!key.startsWith(`${zone}/`) || key.length <= zone.length + 1) {
    return { problem: `a storage key must sit under ${zone}/` }
  }

  return { key }
}
