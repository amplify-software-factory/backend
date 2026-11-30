/**
 * Tests for the mutation that creates the caller's own `User` row.
 *
 * Three properties carry the security of this function, and each has a test here rather than a comment:
 *
 *   1. **The row's id is the caller's `sub`**, never anything from the request. There are no arguments to
 *      take one from, so what is asserted is that the id written equals the identity on the event.
 *   2. **The write is conditional**, so a second call is a no-op rather than a reset of a live account back
 *      to `USER`/`ACTIVE` with every counter at zero.
 *   3. **Each record is checked independently.** A returning caller already has a `User` row and may still be
 *      missing a settings row or an identity row, so every plan runs after a failed condition — and an
 *      `AuthIdentity` failure must not fail the call, because it is merge evidence rather than something the
 *      caller is waiting for. `ensure-records.test.ts` covers the chain itself; this file covers what the
 *      handler hands it.
 *
 * `aws-sdk-client-mock` is used against the document client rather than mocking a store module: this function
 * own module.
 */

import {
  AdminGetUserCommand,
  CognitoIdentityProviderClient,
} from '@aws-sdk/client-cognito-identity-provider'
import { ConditionalCheckFailedException } from '@aws-sdk/client-dynamodb'
import {
  DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
  TransactWriteCommand,
  UpdateCommand,
} from '@aws-sdk/lib-dynamodb'
import { mockClient } from 'aws-sdk-client-mock'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  ROUTE_CONTEXT,
  refusalOf,
  routeEvent,
  unwrapEnvelope,
} from '../../shared/__tests__/route-event'

const testEnv = {
  AUDIT_LOG_TABLE_NAME: 'AuditLog-test-NONE',
  AUTH_IDENTITY_TABLE_NAME: 'AuthIdentity-test-NONE',
  COGNITO_USER_POOL_ID: 'us-east-1_test',
  ENVIRONMENT: 'test',
  ORGANIZATION_MEMBERSHIP_TABLE_NAME: 'OrganizationMembership-test-NONE',
  ORGANIZATION_TABLE_NAME: 'Organization-test-NONE',
  USER_TABLE_NAME: 'User-test-NONE',
}

const documentMock = mockClient(DynamoDBDocumentClient)
const cognitoMock = mockClient(CognitoIdentityProviderClient)
/** The exception DynamoDB raises when `attribute_not_exists(id)` does not hold. */
function conditionalCheckFailed(): ConditionalCheckFailedException {
  return new ConditionalCheckFailedException({
    $metadata: {},
    message: 'the conditional request failed',
  })
}

/** Every `PutCommand` sent at a given table, in order. */
function putsAt(tableName: string): Record<string, unknown>[] {
  return documentMock
    .commandCalls(PutCommand)
    .map((call) => call.args[0].input)
    .filter((input) => input.TableName === tableName)
    .map((input) => input as Record<string, unknown>)
}

/**
 * The `Item` of the first put at a table.
 *
 * Throws rather than returning `undefined` so a test asserting on a field that was never written fails on
 * the absent write, which is the actual defect, instead of on a confusing property access.
 */
function firstItemAt(tableName: string): Record<string, unknown> {
  const [put] = putsAt(tableName)

  if (!put) {
    throw new Error(`nothing was written to ${tableName}`)
  }

  return put.Item as Record<string, unknown>
}

function mutationEvent(identity: unknown) {
  return routeEvent('ensureUserRecord', {}, { identity })
}

async function loadHandler() {
  const { handler } = await import('../handler')
  return {
    handler: (event: unknown, _context?: unknown, _callback?: unknown) =>
      unwrapEnvelope(handler(event, ROUTE_CONTEXT)),
    refusal: (event: unknown) => refusalOf(handler(event, ROUTE_CONTEXT)),
  }
}

/** A Google identity in the shape an ID-token claim carries it: an array, not a JSON string. */
const googleIdentityClaim = [
  { providerName: 'Google', providerType: 'Google', userId: 'google-subject-1' },
]

describe('ensure-user-record handler', () => {
  const originalEnv = process.env

  beforeEach(() => {
    vi.resetModules()
    documentMock.reset()
    cognitoMock.reset()
    cognitoMock.on(AdminGetUserCommand).resolves({ UserAttributes: [] })
    documentMock.on(PutCommand).resolves({})
    documentMock.on(UpdateCommand).resolves({})
    documentMock.on(TransactWriteCommand).resolves({})
    documentMock.on(GetCommand).resolves({})
    process.env = { ...originalEnv, ...testEnv }
    vi.spyOn(console, 'log').mockImplementation(() => {})
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })

  afterEach(() => {
    process.env = originalEnv
    vi.restoreAllMocks()
  })

  it("writes the row under the caller's own sub, conditionally", async () => {
    const { handler } = await loadHandler()

    const result = await handler(mutationEvent({ sub: 'user-1' }), {} as never, () => {})

    expect(result).toEqual({ organizationId: null, userCreated: true, userId: 'user-1' })
    expect(putsAt(testEnv.USER_TABLE_NAME)[0]?.ConditionExpression).toBe('attribute_not_exists(id)')
    expect(firstItemAt(testEnv.USER_TABLE_NAME).id).toBe('user-1')
  })

  it('stamps one instant on createdAt and updatedAt', async () => {
    const { handler } = await loadHandler()

    await handler(mutationEvent({ sub: 'user-1' }), {} as never, () => {})

    const item = firstItemAt(testEnv.USER_TABLE_NAME)
    expect(item.createdAt).toBe(item.updatedAt)
  })

  it('reads the email from Cognito when the token has none, and writes it lowercased', async () => {
    cognitoMock.on(AdminGetUserCommand).resolves({
      UserAttributes: [{ Name: 'email', Value: 'Owner@Example.com' }],
    })
    const { handler } = await loadHandler()
    await handler(mutationEvent({ sub: 'user-1', username: 'user-1' }), {} as never, () => {})
    expect(cognitoMock.commandCalls(AdminGetUserCommand)[0]?.args[0].input.Username).toBe('user-1')
    expect(firstItemAt(testEnv.USER_TABLE_NAME).email).toBe('owner@example.com')
  })

  it('fills the email on an existing row that lacks one, never overwriting', async () => {
    documentMock
      .on(GetCommand, { TableName: testEnv.USER_TABLE_NAME })
      .resolves({ Item: { id: 'user-1' } })
    documentMock
      .on(PutCommand, { TableName: testEnv.USER_TABLE_NAME })
      .rejects(conditionalCheckFailed())
    cognitoMock.on(AdminGetUserCommand).resolves({
      UserAttributes: [{ Name: 'email', Value: 'owner@example.com' }],
    })
    const { handler } = await loadHandler()
    await handler(mutationEvent({ sub: 'user-1', username: 'user-1' }), {} as never, () => {})
    const [update] = documentMock.commandCalls(UpdateCommand).map((call) => call.args[0].input)
    expect(update?.ConditionExpression).toBe('attribute_exists(id) AND attribute_not_exists(email)')
    expect(update?.ExpressionAttributeValues?.[':email']).toBe('owner@example.com')
  })

  it('makes no Cognito call once the row has an email', async () => {
    documentMock
      .on(GetCommand, { TableName: testEnv.USER_TABLE_NAME })
      .resolves({ Item: { email: 'owner@example.com', id: 'user-1' } })
    const { handler } = await loadHandler()
    await handler(mutationEvent({ sub: 'user-1', username: 'user-1' }), {} as never, () => {})
    expect(cognitoMock.commandCalls(AdminGetUserCommand)).toHaveLength(0)
  })

  it("keeps Cognito's username when the identity carries one", async () => {
    const { handler } = await loadHandler()

    await handler(mutationEvent({ sub: 'user-1', username: 'google_1234' }), {} as never, () => {})

    const item = firstItemAt(testEnv.USER_TABLE_NAME)
    expect(item.cognitoUsername).toBe('google_1234')
  })

  it('omits cognitoUsername rather than writing null when there is none', async () => {
    const { handler } = await loadHandler()

    await handler(mutationEvent({ sub: 'user-1' }), {} as never, () => {})

    const item = firstItemAt(testEnv.USER_TABLE_NAME)
    expect('cognitoUsername' in item).toBe(false)
  })

  // The repair path, which the client runs on every launch where a read comes back empty.
  it('succeeds without complaint when the row already exists, reporting userCreated false', async () => {
    documentMock.on(PutCommand).rejects(conditionalCheckFailed())
    const { handler } = await loadHandler()

    const result = await handler(mutationEvent({ sub: 'user-1' }), {} as never, () => {})

    expect(result).toEqual({ organizationId: null, userCreated: false, userId: 'user-1' })
  })

  it('throws when the row cannot be written for any other reason', async () => {
    documentMock.on(PutCommand).rejects(new Error('throughput exceeded'))
    const { handler } = await loadHandler()

    await expect(handler(mutationEvent({ sub: 'user-1' }), {} as never, () => {})).rejects.toThrow(
      'INTERNAL',
    )
    // Answered as INTERNAL, and logged in full for whoever reads the requestId.
    expect(console.error).toHaveBeenCalledWith(
      'route failed',
      expect.objectContaining({
        error: expect.objectContaining({
          message: expect.stringContaining('could not create the user record'),
        }),
      }),
    )
  })

  it('refuses a call with no signed-in caller', async () => {
    const { handler } = await loadHandler()

    await expect(handler(mutationEvent(null), {} as never, () => {})).rejects.toThrow(
      'AUTHENTICATION_REQUIRED',
    )
    expect(documentMock.commandCalls(PutCommand)).toHaveLength(0)
  })

  it('refuses a caller whose sub is empty', async () => {
    const { handler } = await loadHandler()

    await expect(handler(mutationEvent({ sub: '' }), {} as never, () => {})).rejects.toThrow(
      'AUTHENTICATION_REQUIRED',
    )
  })

  it('records one AuthIdentity row per federated identity on the token', async () => {
    const { handler } = await loadHandler()

    await handler(
      mutationEvent({ claims: { identities: googleIdentityClaim }, sub: 'user-1' }),
      {} as never,
      () => {},
    )

    const identityPuts = putsAt(testEnv.AUTH_IDENTITY_TABLE_NAME)
    expect(identityPuts).toHaveLength(1)
    expect(identityPuts[0]?.ConditionExpression).toBe('attribute_not_exists(id)')
    expect(firstItemAt(testEnv.AUTH_IDENTITY_TABLE_NAME).userId).toBe('user-1')
  })

  it('writes no AuthIdentity row for a caller with no federated identity', async () => {
    const { handler } = await loadHandler()

    await handler(mutationEvent({ sub: 'user-1' }), {} as never, () => {})

    expect(putsAt(testEnv.AUTH_IDENTITY_TABLE_NAME)).toHaveLength(0)
  })

  // The independence that matters: a returning caller has a `User` row and may still be missing this.
  it('still records identities when the User row already existed', async () => {
    documentMock
      .on(PutCommand, { TableName: testEnv.USER_TABLE_NAME })
      .rejects(conditionalCheckFailed())
    const { handler } = await loadHandler()

    await handler(
      mutationEvent({ claims: { identities: googleIdentityClaim }, sub: 'user-1' }),
      {} as never,
      () => {},
    )

    expect(putsAt(testEnv.AUTH_IDENTITY_TABLE_NAME)).toHaveLength(1)
  })

  it('does not fail the call when an AuthIdentity write fails', async () => {
    documentMock
      .on(PutCommand, { TableName: testEnv.AUTH_IDENTITY_TABLE_NAME })
      .rejects(new Error('throughput exceeded'))
    const { handler } = await loadHandler()

    const result = await handler(
      mutationEvent({ claims: { identities: googleIdentityClaim }, sub: 'user-1' }),
      {} as never,
      () => {},
    )

    expect(result).toEqual({ organizationId: null, userCreated: true, userId: 'user-1' })
  })

  it('never logs a provider subject', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    const { handler } = await loadHandler()

    await handler(
      mutationEvent({ claims: { identities: googleIdentityClaim }, sub: 'user-1' }),
      {} as never,
      () => {},
    )

    expect(JSON.stringify(log.mock.calls)).not.toContain('google-subject-1')
  })
  describe('an invited member signing in for the first time', () => {
    const invitedRow = {
      id: 'org-1#user-1',
      organizationId: 'org-1',
      status: 'INVITED',
      userId: 'user-1',
    }

    /** The user points at org-1, where they hold an invitation, and org-1 has `organizationStatus`. */
    function givenInvitation(organizationStatus = 'ACTIVE') {
      documentMock
        .on(GetCommand, { TableName: testEnv.USER_TABLE_NAME })
        .resolves({ Item: { id: 'user-1', organizationId: 'org-1' } })
      documentMock
        .on(GetCommand, { TableName: testEnv.ORGANIZATION_MEMBERSHIP_TABLE_NAME })
        .resolves({ Item: invitedRow })
      documentMock
        .on(GetCommand, { TableName: testEnv.ORGANIZATION_TABLE_NAME })
        .resolves({ Item: { id: 'org-1', status: organizationStatus } })
    }

    function sentTransaction() {
      const [transaction] = documentMock
        .commandCalls(TransactWriteCommand)
        .map((call) => call.args[0].input.TransactItems ?? [])
      return transaction ?? []
    }

    it('reads the membership by key, from the organization the user points at', async () => {
      givenInvitation()
      const { handler } = await loadHandler()
      await handler(mutationEvent({ sub: 'user-1' }), {} as never, () => {})
      const membershipRead = documentMock
        .commandCalls(GetCommand)
        .find((call) => call.args[0].input.TableName === testEnv.ORGANIZATION_MEMBERSHIP_TABLE_NAME)
      expect(membershipRead?.args[0].input.Key).toEqual({ id: 'org-1#user-1' })
    })

    it('moves the invitation to ACTIVE, conditional on it still being INVITED', async () => {
      givenInvitation()
      const { handler } = await loadHandler()
      await handler(mutationEvent({ sub: 'user-1' }), {} as never, () => {})
      const [update] = sentTransaction()
      expect(update?.Update).toMatchObject({
        ConditionExpression: '#status = :invited',
        Key: { id: 'org-1#user-1' },
        TableName: testEnv.ORGANIZATION_MEMBERSHIP_TABLE_NAME,
      })
      expect(update?.Update?.ExpressionAttributeValues).toMatchObject({
        ':active': 'ACTIVE',
        ':invited': 'INVITED',
      })
    })

    it('writes the acceptance audit entry in the same transaction as the activation', async () => {
      givenInvitation()
      const { handler } = await loadHandler()
      await handler(mutationEvent({ sub: 'user-1' }), {} as never, () => {})
      expect(sentTransaction()[1]?.Put).toMatchObject({
        Item: {
          authorUserId: 'user-1',
          eventCode: 'ORGANIZATION_MEMBERSHIP_INVITATION_ACCEPTED',
          previousValue: 'INVITED',
          targetRecordId: 'org-1#user-1',
          targetRecordType: 'OrganizationMembership',
          visibility: 'PRIVATE',
        },
        TableName: testEnv.AUDIT_LOG_TABLE_NAME,
      })
    })

    it.each(['DEACTIVATED', 'DELETED'])(
      'leaves the invitation INVITED when its organization is %s, and still returns the organization',
      async (status) => {
        givenInvitation(status)
        documentMock.on(PutCommand).rejects(conditionalCheckFailed())
        const { handler } = await loadHandler()
        const result = await handler(mutationEvent({ sub: 'user-1' }), {} as never, () => {})
        expect(documentMock.commandCalls(TransactWriteCommand)).toHaveLength(0)
        expect(result).toEqual({ organizationId: 'org-1', userCreated: false, userId: 'user-1' })
      },
    )

    it('returns the organization the invitation belongs to, and leaves userCreated false', async () => {
      givenInvitation()
      documentMock.on(PutCommand).rejects(conditionalCheckFailed())
      const { handler } = await loadHandler()
      const result = await handler(mutationEvent({ sub: 'user-1' }), {} as never, () => {})
      expect(result).toEqual({ organizationId: 'org-1', userCreated: false, userId: 'user-1' })
    })

    it('still returns the organization when the activation write fails', async () => {
      givenInvitation()
      documentMock.on(TransactWriteCommand).rejects(new Error('throughput exceeded'))
      const { handler } = await loadHandler()
      const result = await handler(mutationEvent({ sub: 'user-1' }), {} as never, () => {})
      expect(result).toEqual({ organizationId: 'org-1', userCreated: true, userId: 'user-1' })
    })

    it('returns no organization and writes nothing when the user belongs to none', async () => {
      const { handler } = await loadHandler()
      const result = await handler(mutationEvent({ sub: 'user-1' }), {} as never, () => {})
      expect(documentMock.commandCalls(TransactWriteCommand)).toHaveLength(0)
      expect(result).toEqual({ organizationId: null, userCreated: true, userId: 'user-1' })
    })
  })
})
