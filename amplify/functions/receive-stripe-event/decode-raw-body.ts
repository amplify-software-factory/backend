/**
 * Turn a Lambda Function URL event into raw bytes plus a header, and hand both to Stripe's own verifier.
 *
 * **The one job of this module is not losing bytes before they reach Stripe.** `stripe.webhooks
 * .constructEvent` recomputes an HMAC over the exact body Stripe signed, so anything that re-serializes,
 * re-encodes, or trims the payload on the way here breaks verification silently — not with a clear error,
 * but with every signature failing, including genuine ones. That is the whole reason a Lambda
 * Function URL was chosen over anything that transforms the body in flight.
 *
 * **`isBase64Encoded` is not optional to check.** Lambda Function URLs base64-encode a binary body, and
 * whether they consider a JSON payload "binary" for this purpose isn't something a caller should have to
 * assume — the flag on the event says so, decode only when it does, and never both.
 */

export interface VerifySignatureResult {
  error?: string
  payload?: string
  success: boolean
}

/**
 * Decode the event body to the exact string Stripe hashed, or say why it could not be read.
 *
 * Kept separate from Stripe's own `constructEvent` call so this one piece of AWS-specific plumbing has a
 * unit test that needs no Stripe secret at all.
 */
export function decodeRawBody({
  body,
  isBase64Encoded,
}: {
  body: string | undefined
  isBase64Encoded: boolean
}): VerifySignatureResult {
  if (body === undefined) {
    return { error: 'request had no body', success: false }
  }

  const payload = isBase64Encoded ? Buffer.from(body, 'base64').toString('utf8') : body

  return { payload, success: true }
}
