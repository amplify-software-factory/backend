/** Sorts object keys at every depth, so two maps with the same entries print the same. Arrays keep their order. */
function toCanonicalJson(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(toCanonicalJson).join(',')}]`
  }
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value)
      .filter(([, entry]) => entry !== undefined)
      .sort(([a], [b]) => a.localeCompare(b))
    return `{${entries.map(([key, entry]) => `${JSON.stringify(key)}:${toCanonicalJson(entry)}`).join(',')}}`
  }
  return JSON.stringify(value ?? null)
}

/**
 * Whether a stored value and a given one are equal, so a write can answer `UNCHANGED`. Key order is ignored because
 * DynamoDB does not keep the order of a map's keys; a missing value equals null.
 */
export function isSameValue(stored: unknown, given: unknown): boolean {
  return toCanonicalJson(stored) === toCanonicalJson(given)
}
