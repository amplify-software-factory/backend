/** The `sub` of a Cognito ID token: the account's `User.id`. The signature is not checked; AppSync does that. */
export function readSubject(jwt: string): string {
  const payload = jwt.split('.')[1]
  if (!payload) {
    throw new Error('not a JWT')
  }
  const claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as { sub?: unknown }
  if (typeof claims.sub !== 'string') {
    throw new Error('the token has no sub')
  }
  return claims.sub
}
