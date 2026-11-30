/**
 * Tests for the `User` row a new account starts from.
 *
 * The last test in this file is the reason the file exists. `build-user-record.ts` restates every schema default,
 * because Amplify applies `.default(...)` in the AppSync resolver and this function writes DynamoDB directly. A
 * missed field is an absent attribute, so the test reads `identity-models.ts` and fails if a default is not covered.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { buildUserRecord, ZERO_DEFAULT_FIELDS } from '../build-user-record'

const CREATED_AT = '2026-08-30T12:00:00.000Z'

/**
 * No default parameter here on purpose: `function f(x = 'a')` uses `'a'` when called as `f(undefined)`, so a default
 * would make the omitted-username test assert the opposite of what it says.
 */
function buildRecord(cognitoUsername: string | undefined) {
  return buildUserRecord({ cognitoUsername, createdAt: CREATED_AT, userId: 'sub-123' })
}

/** Every `User` field carrying a schema default, read out of the model source. */
function userFieldsWithSchemaDefaults(): string[] {
  const modelSource = readFileSync(
    join(__dirname, '..', '..', '..', 'data', 'models', 'identity-models.ts'),
    'utf8',
  )
  const userBlock = modelSource.slice(
    modelSource.indexOf('\n  User: a\n'),
    modelSource.indexOf('\n  AuthIdentity: a\n'),
  )
  const fields: string[] = []
  let currentField = ''
  for (const line of userBlock.split('\n')) {
    const declaration = /^ {6}([a-zA-Z]+): a\b/.exec(line)
    if (declaration?.[1]) {
      currentField = declaration[1]
    }
    if (line.includes('.default(') && currentField) {
      fields.push(currentField)
    }
  }
  return [...new Set(fields)]
}

describe('buildUserRecord', () => {
  it('keys the row on the Cognito sub', () => {
    expect(buildRecord('cognito-user').id).toBe('sub-123')
  })

  it('starts the account active by default', () => {
    expect(buildRecord('cognito-user').status).toBe('ACTIVE')
  })

  it('stamps both timestamps with the same instant', () => {
    const record = buildRecord('cognito-user')
    expect(record.createdAt).toBe(CREATED_AT)
    expect(record.updatedAt).toBe(CREATED_AT)
  })

  it('omits the Cognito username when there is not one', () => {
    expect(buildRecord(undefined)).not.toHaveProperty('cognitoUsername')
  })

  it('carries the email, full name and organization an invitation supplied, and omits them otherwise', () => {
    const invited = buildUserRecord({
      cognitoUsername: undefined,
      createdAt: CREATED_AT,
      email: 'wei@example.com',
      fullName: 'Li Wei',
      organizationId: 'org-1',
      userId: 'sub-123',
    })
    expect(invited).toMatchObject({
      email: 'wei@example.com',
      fullName: 'Li Wei',
      organizationId: 'org-1',
    })
    expect(buildRecord('cognito-user')).not.toHaveProperty('fullName')
    expect(buildRecord('cognito-user')).not.toHaveProperty('organizationId')
  })

  it('sets every counter to zero rather than leaving it absent', () => {
    const record = buildRecord('cognito-user')
    for (const field of ZERO_DEFAULT_FIELDS) {
      expect(record[field], field).toBe(0)
    }
  })

  it('covers every schema default on the User model', () => {
    const fromSchema = userFieldsWithSchemaDefaults().sort()
    const fromRecord = [...ZERO_DEFAULT_FIELDS].sort()
    expect(fromRecord).toEqual(fromSchema)
  })
})
