/**
 * Tests for the chain.
 *
 * The property this file exists to lock is the one the handler's whole shape rests on: **"already exists" is a
 * missing must end up with a settings row, and a chain that treated a failed condition as a stop would silently
 * never repair one.
 *
 * The other half is the asymmetry — a real failure on a required record stops everything after it, because
 * every row is keyed on the same `sub` and an orphan is worse than an absence; a failure on an optional one is
 * logged and the walk continues.
 */

import { ConditionalCheckFailedException } from '@aws-sdk/client-dynamodb'
import { DynamoDBDocumentClient, PutCommand } from '@aws-sdk/lib-dynamodb'
import { mockClient } from 'aws-sdk-client-mock'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { RecordPlan } from '../ensure-records'

const testEnv = {
  AUDIT_LOG_TABLE_NAME: 'AuditLog-test-NONE',
  AUTH_IDENTITY_TABLE_NAME: 'AuthIdentity-test-NONE',
  COGNITO_USER_POOL_ID: 'us-east-1_test',
  ENVIRONMENT: 'test',
  ORGANIZATION_MEMBERSHIP_TABLE_NAME: 'OrganizationMembership-test-NONE',
  ORGANIZATION_TABLE_NAME: 'Organization-test-NONE',
  SETTINGS_TABLE_NAME: 'Settings-test-NONE',
  USER_TABLE_NAME: 'User-test-NONE',
}

const documentMock = mockClient(DynamoDBDocumentClient)

function conditionalCheckFailed(): ConditionalCheckFailedException {
  return new ConditionalCheckFailedException({
    $metadata: {},
    message: 'the conditional request failed',
  })
}

/** A one-row plan against a named table. */
function plan(
  label: string,
  tableName: string,
  required: boolean,
  items = [{ id: 'user-1' }],
): RecordPlan {
  return { items, label, required, tableName }
}

/** The three plans the handler passes, in its order. */
function accountPlans(): RecordPlan[] {
  return [
    plan('user', testEnv.USER_TABLE_NAME, true),
    plan('settings', testEnv.SETTINGS_TABLE_NAME, true),
    plan('authIdentity', testEnv.AUTH_IDENTITY_TABLE_NAME, false, [{ id: 'GOOGLE#abc' }]),
  ]
}

function tablesWritten(): string[] {
  return documentMock.commandCalls(PutCommand).map((call) => call.args[0].input.TableName as string)
}

async function loadEnsureRecords() {
  const module = await import('../ensure-records')
  return module.ensureRecords
}

describe('ensureRecords', () => {
  const originalEnv = process.env

  beforeEach(() => {
    vi.resetModules()
    documentMock.reset()
    documentMock.on(PutCommand).resolves({})
    process.env = { ...originalEnv, ...testEnv }
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })

  afterEach(() => {
    process.env = originalEnv
    vi.restoreAllMocks()
  })

  it('writes every plan conditionally, in order', async () => {
    const ensureRecords = await loadEnsureRecords()

    const summary = await ensureRecords(accountPlans(), 'user-1')

    expect(tablesWritten()).toEqual([
      testEnv.USER_TABLE_NAME,
      testEnv.SETTINGS_TABLE_NAME,
      testEnv.AUTH_IDENTITY_TABLE_NAME,
    ])
    expect(summary).toEqual({ authIdentity: 'CREATED', settings: 'CREATED', user: 'CREATED' })
    expect(documentMock.commandCalls(PutCommand)[0]?.args[0].input.ConditionExpression).toBe(
      'attribute_not_exists(id)',
    )
  })

  // The reason this function is shaped as a chain rather than a create.
  it('keeps going past a record that already exists', async () => {
    documentMock
      .on(PutCommand, { TableName: testEnv.USER_TABLE_NAME })
      .rejects(conditionalCheckFailed())
    const ensureRecords = await loadEnsureRecords()

    const summary = await ensureRecords(accountPlans(), 'user-1')

    expect(summary.user).toBe('EXISTED')
    expect(summary.settings).toBe('CREATED')
    expect(tablesWritten()).toContain(testEnv.SETTINGS_TABLE_NAME)
  })

  it('repairs a missing settings row on an account that already has a user row', async () => {
    documentMock.on(PutCommand).resolves({})
    documentMock
      .on(PutCommand, { TableName: testEnv.USER_TABLE_NAME })
      .rejects(conditionalCheckFailed())
    documentMock
      .on(PutCommand, { TableName: testEnv.AUTH_IDENTITY_TABLE_NAME })
      .rejects(conditionalCheckFailed())
    const ensureRecords = await loadEnsureRecords()

    const summary = await ensureRecords(accountPlans(), 'user-1')

    expect(summary).toEqual({ authIdentity: 'EXISTED', settings: 'CREATED', user: 'EXISTED' })
  })

  it('reports EXISTED when every record was already there', async () => {
    documentMock.on(PutCommand).rejects(conditionalCheckFailed())
    const ensureRecords = await loadEnsureRecords()

    const summary = await ensureRecords(accountPlans(), 'user-1')

    expect(summary).toEqual({ authIdentity: 'EXISTED', settings: 'EXISTED', user: 'EXISTED' })
  })

  describe('a required record failing', () => {
    it('throws, naming the record', async () => {
      documentMock
        .on(PutCommand, { TableName: testEnv.USER_TABLE_NAME })
        .rejects(new Error('throughput exceeded'))
      const ensureRecords = await loadEnsureRecords()

      await expect(ensureRecords(accountPlans(), 'user-1')).rejects.toThrow(
        'could not create the user record',
      )
    })

    // Every row is keyed on the same sub, so continuing would write rows hanging off a record that is not
    // there. An orphan settings row is worse than none.
    it('stops the chain, leaving no orphans behind it', async () => {
      documentMock
        .on(PutCommand, { TableName: testEnv.USER_TABLE_NAME })
        .rejects(new Error('throughput exceeded'))
      const ensureRecords = await loadEnsureRecords()

      await expect(ensureRecords(accountPlans(), 'user-1')).rejects.toThrow()

      expect(tablesWritten()).toEqual([testEnv.USER_TABLE_NAME])
    })

    it('throws for the settings row too, since a screen cannot render without it', async () => {
      documentMock
        .on(PutCommand, { TableName: testEnv.SETTINGS_TABLE_NAME })
        .rejects(new Error('throughput exceeded'))
      const ensureRecords = await loadEnsureRecords()

      await expect(ensureRecords(accountPlans(), 'user-1')).rejects.toThrow(
        'could not create the settings record',
      )
    })
  })

  describe('an optional record failing', () => {
    it('does not throw, and the chain completes', async () => {
      documentMock
        .on(PutCommand, { TableName: testEnv.AUTH_IDENTITY_TABLE_NAME })
        .rejects(new Error('throughput exceeded'))
      const ensureRecords = await loadEnsureRecords()

      const summary = await ensureRecords(accountPlans(), 'user-1')

      expect(summary.authIdentity).toBe('FAILED')
      expect(summary.user).toBe('CREATED')
    })

    it('is logged with its label and the user id, and nothing from the row', async () => {
      const error = vi.spyOn(console, 'error').mockImplementation(() => {})
      documentMock
        .on(PutCommand, { TableName: testEnv.AUTH_IDENTITY_TABLE_NAME })
        .rejects(new Error('throughput exceeded'))
      const ensureRecords = await loadEnsureRecords()

      await ensureRecords(accountPlans(), 'user-1')

      const logged = JSON.stringify(error.mock.calls)
      expect(logged).toContain('authIdentity')
      expect(logged).toContain('user-1')
      expect(logged).not.toContain('GOOGLE#abc')
    })
  })

  describe('several rows in one plan', () => {
    it('writes each and reports CREATED', async () => {
      const ensureRecords = await loadEnsureRecords()

      const summary = await ensureRecords(
        [
          plan('authIdentity', testEnv.AUTH_IDENTITY_TABLE_NAME, false, [
            { id: 'GOOGLE#a' },
            { id: 'APPLE#b' },
          ]),
        ],
        'user-1',
      )

      expect(documentMock.commandCalls(PutCommand)).toHaveLength(2)
      expect(summary.authIdentity).toBe('CREATED')
    })

    // A partial result is a failure. Reporting it as CREATED is how a half-written set stops being visible.
    it('reports FAILED when one row of several fails', async () => {
      let call = 0
      documentMock.on(PutCommand).callsFake(() => {
        call += 1
        if (call === 2) {
          throw new Error('throughput exceeded')
        }
        return {}
      })
      const ensureRecords = await loadEnsureRecords()

      const summary = await ensureRecords(
        [
          plan('authIdentity', testEnv.AUTH_IDENTITY_TABLE_NAME, false, [
            { id: 'GOOGLE#a' },
            { id: 'APPLE#b' },
          ]),
        ],
        'user-1',
      )

      expect(summary.authIdentity).toBe('FAILED')
    })

    it('still attempts the rest after one row fails', async () => {
      let call = 0
      documentMock.on(PutCommand).callsFake(() => {
        call += 1
        if (call === 1) {
          throw new Error('throughput exceeded')
        }
        return {}
      })
      const ensureRecords = await loadEnsureRecords()

      await ensureRecords(
        [
          plan('authIdentity', testEnv.AUTH_IDENTITY_TABLE_NAME, false, [
            { id: 'GOOGLE#a' },
            { id: 'APPLE#b' },
          ]),
        ],
        'user-1',
      )

      expect(documentMock.commandCalls(PutCommand)).toHaveLength(2)
    })
  })

  // A native sign-up carries no federated identity, which is not an error.
  it('reports NOTHING_TO_DO for an empty plan and writes nothing', async () => {
    const ensureRecords = await loadEnsureRecords()

    const summary = await ensureRecords(
      [plan('authIdentity', testEnv.AUTH_IDENTITY_TABLE_NAME, false, [])],
      'user-1',
    )

    expect(summary.authIdentity).toBe('NOTHING_TO_DO')
    expect(documentMock.commandCalls(PutCommand)).toHaveLength(0)
  })

  it('never treats an empty required plan as a failure', async () => {
    const ensureRecords = await loadEnsureRecords()

    await expect(
      ensureRecords([plan('user', testEnv.USER_TABLE_NAME, true, [])], 'user-1'),
    ).resolves.toEqual({ user: 'NOTHING_TO_DO' })
  })
})
