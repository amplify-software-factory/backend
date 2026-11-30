import { PutCommand } from '@aws-sdk/lib-dynamodb'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  COUNTRY_HEADERS,
  documentMock,
  theRow,
  useHarness,
  validAcceptance,
} from '../legal-harness'

describe('recordLegalAcceptance', () => {
  const harness = useHarness()
  afterEach(() => {
    vi.useRealTimers()
  })

  it('stamps acceptedAt and createdAt as one instant, and returns the row it appended', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-09-05T12:00:00.000Z'))
    await expect(
      harness.call('recordLegalAcceptance', validAcceptance, { headers: COUNTRY_HEADERS }),
    ).resolves.toEqual({
      documentType: 'TERMS_OF_USE',
      legalAcceptanceId: expect.any(String),
      version: '2026-09-01',
    })
    const row = theRow()
    expect(row.acceptedAt).toBe('2026-09-05T12:00:00.000Z')
    // Identical, not merely close: `createdAt` is the GSI sort key and `acceptedAt` is the domain fact.
    expect(row.createdAt).toBe(row.acceptedAt)
  })

  // The heart of it: a client used to be able to backdate its own consent.
  it('ignores a client-supplied timestamp, because there is no such argument', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-09-05T12:00:00.000Z'))
    await harness.call(
      'recordLegalAcceptance',
      {
        ...validAcceptance,
        acceptedAt: '2020-01-01T00:00:00.000Z',
        createdAt: '2020-01-01T00:00:00.000Z',
      },
      { headers: COUNTRY_HEADERS },
    )
    expect(theRow().acceptedAt).toBe('2026-09-05T12:00:00.000Z')
  })

  it('derives ipCountry from the edge header and upper-cases it, whatever its name casing', async () => {
    await harness.call('recordLegalAcceptance', validAcceptance, {
      headers: { 'CloudFront-Viewer-Country': 'jp' },
    })
    expect(theRow().ipCountry).toBe('JP')
  })

  it.each([
    ['the header is missing', {}],
    ['the header is not a country', { 'cloudfront-viewer-country': 'not-a-country' }],
  ])('omits ipCountry when %s', async (_label, headers) => {
    await harness.call('recordLegalAcceptance', validAcceptance, { headers })
    expect('ipCountry' in theRow()).toBe(false)
  })

  it('never writes withdrawnAt', async () => {
    await harness.call('recordLegalAcceptance', validAcceptance)
    expect('withdrawnAt' in theRow()).toBe(false)
  })

  it('appends rather than overwrites, so an id collision fails', async () => {
    await harness.call('recordLegalAcceptance', validAcceptance)
    expect(documentMock.commandCalls(PutCommand)[0]?.args[0].input.ConditionExpression).toBe(
      'attribute_not_exists(id)',
    )
  })

  it.each([
    [
      'an unknown document type',
      { ...validAcceptance, documentType: 'SOMETHING' },
      'LEGAL_DOCUMENT_UNKNOWN',
    ],
    ['a missing document type', { ...validAcceptance, documentType: '  ' }, 'ARGUMENT_REQUIRED'],
    ['a missing version', { ...validAcceptance, version: '  ' }, 'ARGUMENT_REQUIRED'],
    ['a missing content hash', { ...validAcceptance, contentHash: '' }, 'ARGUMENT_REQUIRED'],
  ])('refuses %s', async (_label, args, code) => {
    await expect(harness.refusal('recordLegalAcceptance', args)).resolves.toEqual({
      category: 'INVALID_ARGUMENT',
      code,
    })
    expect(documentMock.commandCalls(PutCommand)).toHaveLength(0)
  })
})
