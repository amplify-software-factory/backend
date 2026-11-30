/**
 * Tests for the profile mutation: the caller's own row, validated before it is written.
 *
 * Three properties carry the security of this function:
 *
 *   1. The row written is the caller's `sub`. There is no id argument to take one from.
 *   2. The row is never created here. A missing user is `USER_NOT_FOUND`.
 *   3. A suspended or deleted user cannot change their profile.
 */
import { DynamoDBDocumentClient, GetCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb'
import { mockClient } from 'aws-sdk-client-mock'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { projectConfig } from '../../../config/project-config'
import {
  ROUTE_CONTEXT,
  refusalOf,
  routeEvent,
  unwrapEnvelope,
} from '../../shared/__tests__/route-event'

const testEnv = {
  ENVIRONMENT: 'test',
  USER_TABLE_NAME: 'User-test-NONE',
}

const documentMock = mockClient(DynamoDBDocumentClient)

/** A strongly consistent read of the caller's row. */
function givenAccount(item: Record<string, unknown> | undefined) {
  documentMock.on(GetCommand).resolves(item === undefined ? {} : { Item: item })
}

const activeAccount = {
  fullName: 'Li Wei',
  jobTitle: 'Head of International Business',
  phoneNumber: '+8613800138000',
  status: 'ACTIVE',
}

async function loadHandler() {
  const { handler } = await import('../handler')
  return {
    call: (args: Record<string, unknown>, sub = 'user-1') =>
      unwrapEnvelope(handler(profileEvent(args, sub), ROUTE_CONTEXT)),
    handler,
    refusal: (args: Record<string, unknown>, sub = 'user-1') =>
      refusalOf(handler(profileEvent(args, sub), ROUTE_CONTEXT)),
  }
}

function profileEvent(args: Record<string, unknown>, sub: string) {
  return routeEvent('updateProfile', args, { identity: { sub, username: sub } })
}

describe('updateProfile handler', () => {
  const originalEnv = process.env

  beforeEach(() => {
    vi.resetModules()
    documentMock.reset()
    documentMock.on(UpdateCommand).resolves({})
    process.env = { ...originalEnv, ...testEnv }
    vi.spyOn(console, 'log').mockImplementation(() => {})
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })

  afterEach(() => {
    vi.restoreAllMocks()
    process.env = originalEnv
  })

  it('writes only to the caller row, keyed on the sub', async () => {
    givenAccount(activeAccount)
    const { call } = await loadHandler()
    await call({ fullName: 'Li Wei Chen' }, 'user-9')
    const [update] = documentMock.commandCalls(UpdateCommand).map((c) => c.args[0].input)
    expect(update?.Key).toEqual({ id: 'user-9' })
    expect(update?.TableName).toBe('User-test-NONE')
  })

  it('refuses a caller with no signed-in identity', async () => {
    const { handler } = await loadHandler()
    const refused = await refusalOf(
      handler(
        routeEvent('updateProfile', { fullName: 'Li' }, { identity: undefined }),
        ROUTE_CONTEXT,
      ),
    )
    expect(refused.category).toBe('UNAUTHENTICATED')
    expect(documentMock.commandCalls(UpdateCommand)).toHaveLength(0)
  })

  it('refuses a user with no record, and writes nothing', async () => {
    givenAccount(undefined)
    const { refusal } = await loadHandler()
    await expect(refusal({ fullName: 'Li Wei' })).resolves.toMatchObject({
      code: 'USER_NOT_FOUND',
    })
    expect(documentMock.commandCalls(UpdateCommand)).toHaveLength(0)
  })

  it.each(['SUSPENDED', 'DELETED'])('refuses a %s user, and writes nothing', async (status) => {
    givenAccount({ ...activeAccount, status })
    const { refusal } = await loadHandler()
    await expect(refusal({ fullName: 'Li Wei' })).resolves.toMatchObject({
      code: 'USER_NOT_ACTIVE',
    })
    expect(documentMock.commandCalls(UpdateCommand)).toHaveLength(0)
  })

  it('returns UNCHANGED and writes nothing when every given value already matches', async () => {
    givenAccount(activeAccount)
    const { call } = await loadHandler()
    await expect(
      call({ fullName: 'Li Wei', jobTitle: activeAccount.jobTitle }),
    ).resolves.toMatchObject({
      outcome: 'UNCHANGED',
    })
    expect(documentMock.commandCalls(UpdateCommand)).toHaveLength(0)
  })

  it('treats an omitted or null argument as unchanged', async () => {
    givenAccount(activeAccount)
    const { call } = await loadHandler()
    await expect(call({ fullName: null, jobTitle: null })).resolves.toMatchObject({
      fullName: 'Li Wei',
      jobTitle: 'Head of International Business',
      notificationPreferences: null,
      outcome: 'UNCHANGED',
      phoneNumber: '+8613800138000',
      preferredLanguage: null,
      profileImageKey: null,
      themeMode: null,
    })
  })

  it('clears the job title and phone number on an empty string', async () => {
    givenAccount(activeAccount)
    const { call } = await loadHandler()
    await call({ jobTitle: '', phoneNumber: '' })
    const [update] = documentMock.commandCalls(UpdateCommand).map((c) => c.args[0].input)
    expect(update?.ExpressionAttributeValues).toMatchObject({ ':jobTitle': '', ':phoneNumber': '' })
  })

  it('refuses an empty full name, because it cannot be cleared', async () => {
    givenAccount(activeAccount)
    const { refusal } = await loadHandler()
    await expect(refusal({ fullName: '   ' })).resolves.toMatchObject({ code: 'ARGUMENT_REQUIRED' })
    expect(documentMock.commandCalls(UpdateCommand)).toHaveLength(0)
  })

  it('refuses a reserved full name', async () => {
    givenAccount(activeAccount)
    const { refusal } = await loadHandler()
    await expect(refusal({ fullName: projectConfig.displayName })).resolves.toMatchObject({
      code: 'FULL_NAME_RESERVED',
    })
  })

  it('refuses a phone number that is not E.164', async () => {
    givenAccount(activeAccount)
    const { refusal } = await loadHandler()
    await expect(refusal({ phoneNumber: '13800138000' })).resolves.toMatchObject({
      code: 'PHONE_NUMBER_INVALID',
    })
  })

  it('refuses a job title over the limit', async () => {
    givenAccount(activeAccount)
    const { refusal } = await loadHandler()
    await expect(refusal({ jobTitle: 'x'.repeat(101) })).resolves.toMatchObject({
      code: 'JOB_TITLE_TOO_LONG',
    })
  })

  it('reads with a consistent read, so a just-written value is never stale', async () => {
    givenAccount(activeAccount)
    const { call } = await loadHandler()
    await call({ fullName: 'Li Wei Chen' })
    const [read] = documentMock.commandCalls(GetCommand).map((c) => c.args[0].input)
    expect(read?.ConsistentRead).toBe(true)
  })

  it('writes the preferences that used to go through the generated update, together in one write', async () => {
    givenAccount(activeAccount)
    const { call } = await loadHandler()
    await expect(
      call({
        notificationPreferences: { deliveryChannel: 'IN_APP_ONLY', weeklyDigestEnabled: false },
        preferredLanguage: 'zh-Hans',
        themeMode: 'DARK',
      }),
    ).resolves.toMatchObject({
      outcome: 'APPLIED',
      preferredLanguage: 'zh-Hans',
      themeMode: 'DARK',
    })
    const updates = documentMock.commandCalls(UpdateCommand).map((c) => c.args[0].input)
    expect(updates).toHaveLength(1)
    expect(updates[0]?.ExpressionAttributeValues).toMatchObject({
      ':notificationPreferences': { deliveryChannel: 'IN_APP_ONLY', weeklyDigestEnabled: false },
      ':preferredLanguage': 'zh-Hans',
      ':themeMode': 'DARK',
    })
  })

  it('removes the profile photo with its flag, and refuses the flag with a new key', async () => {
    givenAccount({ ...activeAccount, profileImage: { uri: 'profiles/id/old.webp' } })
    const { call, refusal } = await loadHandler()
    await expect(call({ clearProfileImage: true })).resolves.toMatchObject({
      outcome: 'APPLIED',
      profileImageKey: null,
    })
    expect(
      documentMock.commandCalls(UpdateCommand).map((c) => c.args[0].input)[0]
        ?.ExpressionAttributeValues,
    ).toMatchObject({ ':profileImage': null })
    await expect(
      refusal({ clearProfileImage: true, profileImageKey: 'profiles/id/new.webp' }),
    ).resolves.toMatchObject({ code: 'ARGUMENT_INVALID' })
  })
  it('leaves a profile without a photo unchanged when asked to remove it', async () => {
    givenAccount(activeAccount)
    const { call } = await loadHandler()
    await expect(call({ clearProfileImage: true })).resolves.toMatchObject({
      outcome: 'UNCHANGED',
    })
    expect(documentMock.commandCalls(UpdateCommand)).toHaveLength(0)
  })
  it('refuses a language outside the launch languages', async () => {
    givenAccount(activeAccount)
    const { refusal } = await loadHandler()
    await expect(refusal({ preferredLanguage: 'de' })).resolves.toMatchObject({
      code: 'ARGUMENT_INVALID',
    })
    expect(documentMock.commandCalls(UpdateCommand)).toHaveLength(0)
  })

  it('stores only the known notification keys', async () => {
    givenAccount(activeAccount)
    const { call } = await loadHandler()
    await call({ notificationPreferences: { agentRunsEnabled: true, unknownKey: true } })
    const [update] = documentMock.commandCalls(UpdateCommand).map((c) => c.args[0].input)
    expect(update?.ExpressionAttributeValues?.[':notificationPreferences']).toEqual({
      agentRunsEnabled: true,
    })
  })
})
