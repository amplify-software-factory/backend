/**
 * Who is calling, as `serveRoute` hands it to a route: a type and, for a signed-in caller, the user id.
 *
 * Pure: it reads the AppSync `identity` and nothing else, so it needs no table and widens no grant. A staff
 * member is also a signed-in user, so a route that admits `user` admits staff too, exactly as
 * `allow.authenticated()` does today; a route that admits only `staff` admits group members alone.
 */
import { isStaff } from './is-staff'
import { readCallerId } from './read-caller-id'
import { readOptionalCallerId } from './read-optional-caller-id'

/** Who is calling: nobody, a signed-in user, or a signed-in user in a staff group. */
export type CallerType = 'guest' | 'staff' | 'user'

/** A signed-in caller. A guest has no actor. */
export interface Actor {
  type: 'staff' | 'user'
  userId: string
}

export function readCallerType(identity: unknown): CallerType {
  if (readOptionalCallerId(identity) === null) {
    return 'guest'
  }
  return isStaff(identity) ? 'staff' : 'user'
}

/** Whether a route that lists `callers` is open to a caller of `type`. */
export function canCallerTypeCall(callers: readonly CallerType[], type: CallerType): boolean {
  if (type === 'staff') {
    return callers.includes('staff') || callers.includes('user')
  }
  return callers.includes(type)
}

/** The signed-in caller as an actor. Throws for a guest; `serveRoute` refuses a guest before this runs. */
export function resolveActor(identity: unknown): Actor {
  return {
    type: isStaff(identity) ? 'staff' : 'user',
    userId: readCallerId(identity),
  }
}
