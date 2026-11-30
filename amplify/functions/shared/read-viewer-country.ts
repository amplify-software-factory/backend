const VIEWER_COUNTRY_HEADER = 'cloudfront-viewer-country'

/**
 * The two-letter country the edge saw the request from, upper-cased, or undefined. Derived server-side and coarse:
 * never a raw IP.
 */
export function readViewerCountry(
  headers: Readonly<Record<string, string | undefined>>,
): string | undefined {
  const value = headers[VIEWER_COUNTRY_HEADER]
  return typeof value === 'string' && /^[A-Za-z]{2}$/.test(value) ? value.toUpperCase() : undefined
}
