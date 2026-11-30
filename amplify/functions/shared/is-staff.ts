// Reads event.identity.groups: AppSync sends the groups with every call, so no Cognito lookup is needed.
// WARNING: an authorization check. Group membership must never be a display label or a value a client can set.

const STAFF_GROUPS: ReadonlySet<string> = new Set(['admin', 'moderator', 'support'])

/** True when the caller's Cognito groups include any of `admin`, `moderator` or `support`. */
export function isStaff(identity: unknown): boolean {
  if (!identity || typeof identity !== 'object' || !('groups' in identity)) {
    return false
  }

  const { groups } = identity as { groups: unknown }

  return Array.isArray(groups) && groups.some((group) => STAFF_GROUPS.has(group))
}
