/**
 * Which schema field AppSync is resolving, for the handlers that route several operations to one Lambda.
 *
 * WARNING: **it is `event.fieldName`, at the top level — NOT `event.info.fieldName`.** Ten handlers read the
 * nested form and every custom mutation and query in this schema failed at runtime with
 * `TypeError: Cannot read properties of undefined (reading 'fieldName')`, surfacing to clients as
 * `Lambda:Unhandled`. Read off the deployed resolver rather than inferred — `a.handler.function()` builds a
 * pipeline resolver whose invoke step sends exactly this and nothing else:
 *
 * ```
 * "payload": {
 *   "typeName":  $util.toJson($ctx.stash.get("typeName")),
 *   "fieldName": $util.toJson($ctx.stash.get("fieldName")),
 *   "arguments": $util.toJson($ctx.arguments),
 *   "identity":  $util.toJson($ctx.identity),
 *   "source":    $util.toJson($ctx.source),
 *   "request":   $util.toJson($ctx.request),
 *   "prev":      $util.toJson($ctx.prev)
 * }
 * ```
 *
 * **There is no `info` key in that payload at all.** `AppSyncResolverEvent` from `@types/aws-lambda` declares
 * one and types it as required, because that shape belongs to a *direct* Lambda resolver configured to send
 * the full context — which is not what Amplify generates. So `tsc` verified the field access happily, Biome
 * saw valid syntax, and every unit test passed because each one hand-built an event with an `info` object AWS
 * never sends. **A test fixture that invents its input cannot catch a wrong input**, and that is the whole
 * reason this reached a deployed environment: nothing in the repo compared the fixture against the wire.
 *
 * Both shapes are accepted, and that is deliberate rather than defensive clutter. The top-level form is what
 * Amplify sends today; the nested form is what the SDK type promises and what a direct resolver would send if
 * anyone ever configures one. Reading whichever is present means the handlers cannot break again in either
 * direction, and it lets the existing fixtures keep testing routing behaviour while a new test covers the real
 * payload.
 *
 * Shaped like `./read-caller-id.ts` on purpose — `unknown` in, narrowed here, so no caller repeats the cast.
 */

/** The field being resolved, or a thrown error naming the Lambda that could not tell. */
export function readFieldName(event: unknown, lambdaName: string): string {
  if (event && typeof event === 'object') {
    const candidate = event as { fieldName?: unknown; info?: { fieldName?: unknown } }

    // Top level first, because that is what Amplify actually sends.
    if (typeof candidate.fieldName === 'string' && candidate.fieldName.length > 0) {
      return candidate.fieldName
    }

    if (typeof candidate.info?.fieldName === 'string' && candidate.info.fieldName.length > 0) {
      return candidate.info.fieldName
    }
  }

  // Never reachable through AppSync, which always stashes the field it is resolving. Thrown rather than
  // returned as a fallback string so a payload shape changing under us fails by name instead of routing to
  // whichever operation happens to sort first.
  throw new Error(`${lambdaName} could not read the resolved field name from its event`)
}
