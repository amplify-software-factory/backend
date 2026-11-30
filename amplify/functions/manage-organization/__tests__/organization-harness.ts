/**
 * The shared fake for the manage-organization handler tests: a small in-memory table per model that answers the
 * reads, a recorder for the transactions, and a mocked Cognito store. Each case seeds the rows it starts from.
 *
 * The fake answers `GetCommand`, `BatchGetCommand`, `QueryCommand` (by `organizationId`) and `TransactWriteCommand`.
 * A case that expects a lost condition makes `TransactWriteCommand` reject with `conditionFailed()`.
 */
import { ConditionalCheckFailedException } from '@aws-sdk/client-dynamodb'
import {
  BatchGetCommand,
  type BatchGetCommandInput,
  DynamoDBDocumentClient,
  GetCommand,
  QueryCommand,
  TransactWriteCommand,
} from '@aws-sdk/lib-dynamodb'
import { mockClient } from 'aws-sdk-client-mock'
import { afterEach, beforeEach, vi } from 'vitest'
import {
  ROUTE_CONTEXT,
  refusalOf,
  routeEvent,
  unwrapEnvelope,
} from '../../shared/__tests__/route-event'

export const TABLES = {
  auditLog: 'AuditLog-test-NONE',
  membership: 'OrganizationMembership-test-NONE',
  organization: 'Organization-test-NONE',
  role: 'OrganizationRole-test-NONE',
  user: 'User-test-NONE',
}

const testEnv = {
  AUDIT_LOG_TABLE_NAME: TABLES.auditLog,
  COGNITO_USER_POOL_ID: 'pool-test',
  ENVIRONMENT: 'test',
  ORGANIZATION_MEMBERSHIP_TABLE_NAME: TABLES.membership,
  ORGANIZATION_ROLE_TABLE_NAME: TABLES.role,
  ORGANIZATION_TABLE_NAME: TABLES.organization,
  USER_TABLE_NAME: TABLES.user,
}

export const ORG = 'org-1'
export const OWNER = 'owner-1'
export const ADMIN_ROLE = 'role-admin'
export const VIEWER_ROLE = 'role-viewer'

export const cognito = {
  createInvitedAccount: vi.fn(),
  getCognitoAccount: vi.fn(),
  resendInvitation: vi.fn(),
  restartInvitation: vi.fn(),
  setSignInEnabled: vi.fn(),
  signOutEverywhere: vi.fn(),
}

// The factory runs when the handler first imports the store, after `cognito` exists.
vi.mock('../cognito-store', () => cognito)

export const documentMock = mockClient(DynamoDBDocumentClient)

/** Rows by table name, then by id. Reset before each case. */
let rows: Record<string, Record<string, Record<string, unknown>>> = {}

export function given(table: string, id: string, row: Record<string, unknown>): void {
  rows[table] = { ...rows[table], [id]: { id, ...row } }
}

export function seedUser(userId: string, fields: Record<string, unknown> = {}): void {
  given(TABLES.user, userId, {
    email: `${userId}@example.com`,
    fullName: userId,
    organizationId: ORG,
    ...fields,
  })
}

export function seedRole(
  id: string,
  baseLevel: string,
  fields: Record<string, unknown> = {},
): void {
  given(TABLES.role, id, {
    approvalAbilities: [],
    baseLevel,
    capabilities: [],
    defaultRoleKey: null,
    featureAccess: [],
    name: id,
    organizationId: ORG,
    ...fields,
  })
}

export function seedMember(userId: string, roleId: string, status = 'ACTIVE'): void {
  given(TABLES.membership, `${ORG}#${userId}`, { organizationId: ORG, roleId, status, userId })
  seedUser(userId)
}

/** An organization, its Admin and Viewer default roles, and its owner on the Admin role. */
export function seedOrganization(fields: Record<string, unknown> = {}): void {
  given(TABLES.organization, ORG, { name: 'Acme', ownerUserId: OWNER, status: 'ACTIVE', ...fields })
  seedRole(ADMIN_ROLE, 'ADMIN', { defaultRoleKey: 'ADMIN', name: 'Admin' })
  seedRole(VIEWER_ROLE, 'RESTRICTED', { defaultRoleKey: 'VIEWER', name: 'Viewer' })
  seedMember(OWNER, ADMIN_ROLE)
}

export function conditionFailed(): ConditionalCheckFailedException {
  return new ConditionalCheckFailedException({
    $metadata: {},
    message: 'The conditional request failed',
  })
}

/** Every transaction sent, as its list of items. */
export function sentTransactions() {
  return documentMock
    .commandCalls(TransactWriteCommand)
    .map((call) => call.args[0].input.TransactItems ?? [])
}

/** The items of every transaction sent, flattened. */
export function sentItems() {
  return sentTransactions().flat()
}

/** The audit entries written, in order. */
/** The values of the one `Organization` update in the sent transactions. */
export function sentOrganizationUpdate(): Record<string, unknown> {
  const update = sentItems().find((item) => item.Update?.TableName === TABLES.organization)?.Update
  return (update?.ExpressionAttributeValues ?? {}) as Record<string, unknown>
}

export function sentAuditEntries(): Record<string, unknown>[] {
  return sentItems()
    .filter((item) => item.Put?.TableName === TABLES.auditLog)
    .map((item) => item.Put?.Item as Record<string, unknown>)
}

/** Install the fake and the test environment around every case of the calling file. */
export function useOrganizationHarness() {
  const originalEnv = process.env

  beforeEach(() => {
    vi.resetModules()
    vi.clearAllMocks()
    documentMock.reset()
    rows = {}
    documentMock.on(GetCommand).callsFake(async (input) => ({
      Item: rows[input.TableName as string]?.[input.Key?.id as string],
    }))
    documentMock.on(BatchGetCommand).callsFake(async (input: BatchGetCommandInput) => ({
      Responses: Object.fromEntries(
        Object.entries(input.RequestItems ?? {}).map(([table, request]) => [
          table,
          (request.Keys ?? []).map((key) => rows[table]?.[key.id as string]).filter(Boolean),
        ]),
      ),
    }))
    documentMock.on(QueryCommand).callsFake(async (input) => {
      const organizationId = input.ExpressionAttributeValues?.[':organizationId']
      const matches = Object.values(rows[input.TableName as string] ?? {}).filter(
        (row) => row.organizationId === organizationId,
      )
      return { Items: input.ScanIndexForward === false ? matches.reverse() : matches }
    })
    documentMock.on(TransactWriteCommand).resolves({})
    process.env = { ...originalEnv, ...testEnv }
    vi.spyOn(console, 'log').mockImplementation(() => {})
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })

  afterEach(() => {
    vi.restoreAllMocks()
    process.env = originalEnv
  })

  async function loadHandler() {
    const { handler } = await import('../handler')
    return handler
  }

  return {
    async call(
      field: string,
      args: Record<string, unknown>,
      sub: string,
      headers: Record<string, string> = {},
    ) {
      const handler = await loadHandler()
      return unwrapEnvelope(
        handler(
          routeEvent(field, args, { headers, identity: { sub, username: sub } }),
          ROUTE_CONTEXT,
        ),
      )
    },
    /** The handler's answer exactly as the resolver receives it: `{ data }` or `{ error }`. */
    async envelope(field: string, args: Record<string, unknown>, sub: string) {
      const handler = await loadHandler()
      return handler(
        routeEvent(field, args, { identity: { sub, username: sub } }),
        ROUTE_CONTEXT,
      ) as Promise<{ error?: { errorInfo: unknown; errorType: string; message: string } }>
    },
    async refusal(field: string, args: Record<string, unknown>, sub: string) {
      const handler = await loadHandler()
      return refusalOf(
        handler(routeEvent(field, args, { identity: { sub, username: sub } }), ROUTE_CONTEXT),
      )
    },
  }
}
