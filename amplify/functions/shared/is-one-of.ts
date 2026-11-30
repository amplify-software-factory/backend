/** Narrows an unknown value to one of an enum's values from `data/enum-values.ts`. */
export function isOneOf<T extends string>(values: readonly T[], value: unknown): value is T {
  return typeof value === 'string' && (values as readonly string[]).includes(value)
}
