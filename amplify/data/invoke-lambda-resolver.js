/**
 * The one APPSYNC_JS resolver every Lambda-backed operation uses: invoke the Lambda's shared data source, then
 * return its `data`, or raise its `error` as a GraphQL error with `errorType` and `errorInfo`.
 *
 * Why not `a.handler.function`: it can only send a message string back (a throw arrives as
 * `Lambda:Unhandled`), and it costs six resources per field in Amplify's `FunctionDirectiveStack`, which
 * CloudFormation caps at 500. A shared data source costs its role, policy and data source once per Lambda.
 *
 * The payload keeps the field names `a.handler.function` sends (`fieldName`, `typeName`, `arguments`, `identity`,
 * `source`, `request.headers`) so `shared/read-route.ts` and `shared/serve-route.ts` read it unchanged.
 * `envelope: true` tells `shared/serve-route.ts` to answer `{ data }` or `{ error }` instead of throwing.
 *
 * check it with `aws appsync evaluate-code` before a deploy.
 *
 * The Lambda half of this contract is functions/shared/serve-route.ts.
 */
import { util } from '@aws-appsync/utils'

/** Fixed, because no Lambda answered: a timeout, a throttle, or an out-of-memory crash. */
const UNAVAILABLE_INFO = {
  category: 'UNAVAILABLE',
  details: null,
  docsUrl: null,
  fieldErrors: null,
  hint: 'Try again in a moment.',
  requestId: null,
  retryable: true,
  retryAfterSeconds: null,
}

/** @param {import('@aws-appsync/utils').Context} ctx */
export function request(ctx) {
  return {
    operation: 'Invoke',
    payload: {
      arguments: ctx.arguments,
      envelope: true,
      fieldName: ctx.info.fieldName,
      identity: ctx.identity,
      request: { headers: ctx.request.headers },
      source: ctx.source,
      typeName: ctx.info.parentTypeName,
    },
  }
}

/** @param {import('@aws-appsync/utils').Context} ctx */
export function response(ctx) {
  if (ctx.error) {
    util.error('The service is temporarily unavailable.', 'UNAVAILABLE', null, UNAVAILABLE_INFO)
  }
  const result = ctx.result
  if (result.error) {
    util.error(result.error.message, result.error.errorType, null, result.error.errorInfo)
  }
  return result.data
}
