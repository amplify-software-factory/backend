import { DynamoDBDocumentClient, PutCommand, QueryCommand } from '@aws-sdk/lib-dynamodb'
import { mockClient } from 'aws-sdk-client-mock'
import { expect } from 'vitest'
import { useLambdaHarness } from '../../shared/__tests__/use-lambda-harness'

const testEnv = {
  ENVIRONMENT: 'test',
  LEGAL_ACCEPTANCE_TABLE_NAME: 'LegalAcceptance-test-NONE',
}

export const COUNTRY_HEADERS = { 'cloudfront-viewer-country': 'JP' }

export const validAcceptance = {
  contentHash: 'sha256:abc',
  documentType: 'TERMS_OF_USE',
  locale: 'en',
  version: '2026-09-01',
}

export const documentMock = mockClient(DynamoDBDocumentClient)

/** The one row written. */
export function theRow(): Record<string, unknown> {
  const calls = documentMock.commandCalls(PutCommand)
  expect(calls).toHaveLength(1)
  return calls[0]?.args[0].input.Item as Record<string, unknown>
}

export function useHarness() {
  return useLambdaHarness({
    env: testEnv,
    importHandler: () => import('../handler'),
    setup: () => {
      documentMock.reset()
      documentMock.on(PutCommand).resolves({})
      documentMock.on(QueryCommand).resolves({ Items: [] })
    },
  })
}
