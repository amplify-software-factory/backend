/**
 * The data schema: the source of truth for models, enums and custom types.
 *
 * Domain files under `./models/` export the tables. Files under `./operations/` export the custom queries and
 * mutations served by Lambdas. This file composes them into one `a.schema`. A removable feature spreads its own
 * files under "Features", so removing it is deleting those files and their lines.
 */
import { a, type ClientSchema, defineData } from '@aws-amplify/backend'
import { customTypes } from './custom-types'
import { enums } from './enums'
import { auditModels } from './models/audit-models'
import { idempotencyModels } from './models/idempotency-models'
import { identityModels } from './models/identity-models'
import { installModels } from './models/install-models'
import { notificationModels } from './models/notification-models'
import { organizationModels } from './models/organization-models'
import { platformModels } from './models/platform-models'
import { identityOperations } from './operations/identity-operations'
import { organizationOperations } from './operations/organization-operations'

const schema = a.schema({
  // ─── Models ───
  ...auditModels,
  ...idempotencyModels,
  ...identityModels,
  ...installModels,
  ...notificationModels,
  ...organizationModels,
  ...platformModels,

  // ─── Custom queries and mutations ───
  ...identityOperations,
  ...organizationOperations,

  // ─── Shared vocabulary ───
  ...enums,
  ...customTypes,
})

export type Schema = ClientSchema<typeof schema>

/**
 * The AppSync GraphQL API. `userPool` is the default mode because every write belongs to an identified person.
 */
export const data = defineData({
  authorizationModes: {
    defaultAuthorizationMode: 'userPool',
  },
  schema,
})
