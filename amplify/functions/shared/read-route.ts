/**
 * Pick the route an AppSync event is asking for, out of a Lambda's own route table.
 *
 * Several operations share one Lambda, so each handler declares `const routes = { … }` keyed by schema field
 * name and calls `serveRoute`, which calls this once. The field is `event.fieldName` at the top level, which is
 * what Amplify sends; see `./read-field-name.ts` for why `event.info.fieldName` is not.
 */
import { readFieldName } from './read-field-name'

/**
 * The route registered for this event's field, and the field name itself.
 *
 * @param routes - The Lambda's route table, keyed by schema field name. Keys sort A–Z.
 * @throws When the event carries no readable field name, or names a field this Lambda has no route for. An
 *   unroutable field means the schema and the handler disagree, which is a deploy-time mistake: falling back to
 *   any route at all would run the wrong mutation against a real account.
 */
export function readRoute<TRoute>(
  event: unknown,
  routes: Readonly<Record<string, TRoute>>,
  lambdaName: string,
): { fieldName: string; route: TRoute } {
  const fieldName = readFieldName(event, lambdaName)
  const route = Object.hasOwn(routes, fieldName) ? routes[fieldName] : undefined
  if (!route) {
    throw new Error(`${lambdaName} has no route for ${fieldName}`)
  }
  return { fieldName, route }
}
