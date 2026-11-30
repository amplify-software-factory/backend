import { PutCommand } from '@aws-sdk/lib-dynamodb'
import { describe, expect, it } from 'vitest'
import { STAFF_IDENTITY } from '../../shared/__tests__/use-lambda-harness'
import { COUNTRY_HEADERS, documentMock, theRow, useHarness, validAcceptance } from './legal-harness'

describe('manage-legal-acceptance handler', () => {
  const harness = useHarness()

  it.each(['recordLegalAcceptance', 'recordLegalWithdrawal'])(
    'refuses a guest on %s before touching a table',
    async (field) => {
      await expect(harness.refusal(field, validAcceptance, { identity: null })).resolves.toEqual({
        category: 'UNAUTHENTICATED',
        code: 'AUTHENTICATION_REQUIRED',
      })
      expect(documentMock.calls()).toHaveLength(0)
    },
  )

  it('fails loudly on an unrouted field name', async () => {
    await expect(harness.call('withdrawLegalAcceptance', validAcceptance)).rejects.toThrow(
      'manage-legal-acceptance has no route for withdrawLegalAcceptance',
    )
    expect(documentMock.commandCalls(PutCommand)).toHaveLength(0)
  })

  it('keys the row on the token subject, never an argument', async () => {
    await harness.call(
      'recordLegalAcceptance',
      { ...validAcceptance, userId: 'someone-else' },
      { headers: COUNTRY_HEADERS },
    )
    expect(theRow().userId).toBe('user-1')
  })

  it('serves staff on their own consent, as a signed-in caller', async () => {
    await harness.call('recordLegalAcceptance', validAcceptance, { identity: STAFF_IDENTITY })
    expect(theRow().userId).toBe('staff-1')
  })
})
