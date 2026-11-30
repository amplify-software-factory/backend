import { PutCommand, QueryCommand } from '@aws-sdk/lib-dynamodb'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { COUNTRY_HEADERS, documentMock, theRow, useHarness } from '../legal-harness'

const acceptedRow = {
  acceptedAt: '2026-01-01T00:00:00.000Z',
  contentHash: 'sha256:abc',
  documentType: 'PRIVACY_POLICY',
  locale: 'en',
  version: '2026-01-01',
}

const withdraw = { documentType: 'PRIVACY_POLICY' }

describe('recordLegalWithdrawal', () => {
  const harness = useHarness()
  afterEach(() => {
    vi.useRealTimers()
  })

  it('copies what it withdraws rather than trusting the caller', async () => {
    documentMock.on(QueryCommand).resolves({ Items: [acceptedRow] })
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-09-05T12:00:00.000Z'))
    await expect(
      harness.call(
        'recordLegalWithdrawal',
        { ...withdraw, contentHash: 'sha256:forged', version: '9999-99-99' },
        { headers: COUNTRY_HEADERS },
      ),
    ).resolves.toEqual({
      documentType: 'PRIVACY_POLICY',
      legalAcceptanceId: expect.any(String),
      version: '2026-01-01',
    })
    const row = theRow()
    expect(row.version).toBe('2026-01-01')
    expect(row.contentHash).toBe('sha256:abc')
    expect(row.acceptedAt).toBe('2026-01-01T00:00:00.000Z')
    expect(row.withdrawnAt).toBe('2026-09-05T12:00:00.000Z')
    expect(row.ipCountry).toBe('JP')
  })

  it('reads the index newest-first, since the latest row is the state', async () => {
    documentMock.on(QueryCommand).resolves({ Items: [acceptedRow] })
    await harness.call('recordLegalWithdrawal', withdraw)
    const query = documentMock.commandCalls(QueryCommand)[0]?.args[0].input
    expect(query?.IndexName).toBe('UserIdIndex')
    expect(query?.ScanIndexForward).toBe(false)
  })

  it('refuses when there is nothing to withdraw', async () => {
    await expect(
      harness.refusal('recordLegalWithdrawal', { documentType: 'TERMS_OF_USE' }),
    ).resolves.toEqual({ category: 'NOT_FOUND', code: 'LEGAL_ACCEPTANCE_NOT_FOUND' })
    expect(documentMock.commandCalls(PutCommand)).toHaveLength(0)
  })

  it('refuses a second withdrawal', async () => {
    documentMock
      .on(QueryCommand)
      .resolves({ Items: [{ ...acceptedRow, withdrawnAt: '2026-06-01T00:00:00.000Z' }] })
    await expect(harness.refusal('recordLegalWithdrawal', withdraw)).resolves.toEqual({
      category: 'CONFLICT',
      code: 'LEGAL_ACCEPTANCE_ALREADY_WITHDRAWN',
    })
  })

  // The query is not filtered server-side, so the store must pick the right document type itself.
  it('ignores rows for other document types', async () => {
    documentMock
      .on(QueryCommand)
      .resolves({ Items: [{ ...acceptedRow, documentType: 'TERMS_OF_USE' }] })
    await expect(harness.refusal('recordLegalWithdrawal', withdraw)).resolves.toMatchObject({
      code: 'LEGAL_ACCEPTANCE_NOT_FOUND',
    })
  })

  it('refuses an unknown document type before reading', async () => {
    await expect(
      harness.refusal('recordLegalWithdrawal', { documentType: 'SOMETHING' }),
    ).resolves.toMatchObject({ code: 'LEGAL_DOCUMENT_UNKNOWN' })
    expect(documentMock.calls()).toHaveLength(0)
  })
})
