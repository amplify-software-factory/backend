/**
 * Tests for the Embedded Metric Format payload.
 *
 * Worth testing because the failure is silent: a payload with the wrong `_aws` shape logs perfectly and
 * produces no CloudWatch metric at all, so nothing tells you the signal is missing except its absence
 * months later.
 *
 * The last test is the one that matters most — a dimension value becomes a CloudWatch dimension, published
 * and retained far longer than a log line, so nothing identifying may ever reach it.
 */

import { describe, expect, it } from 'vitest'
import { projectConfig } from '../../../config/project-config'
import { buildLinkOutcomeMetric } from '../link-outcome-metric'

const TIMESTAMP = 1_780_000_000_000

function parse(outcome: Parameters<typeof buildLinkOutcomeMetric>[0]) {
  return JSON.parse(buildLinkOutcomeMetric(outcome, TIMESTAMP))
}

describe('buildLinkOutcomeMetric', () => {
  it('declares the metric CloudWatch reads', () => {
    const payload = parse('LINKED')

    expect(payload._aws.CloudWatchMetrics).toEqual([
      {
        Dimensions: [['Outcome']],
        Metrics: [{ Name: 'FederatedLinkOutcome', Unit: 'Count' }],
        Namespace: `${projectConfig.metricNamespace}/Auth`,
      },
    ])
  })

  it('carries the timestamp in milliseconds, as EMF requires', () => {
    expect(parse('LINKED')._aws.Timestamp).toBe(TIMESTAMP)
  })

  it('emits a value of one alongside its dimension', () => {
    const payload = parse('LINKED')

    expect(payload.FederatedLinkOutcome).toBe(1)
    expect(payload.Outcome).toBe('LINKED')
  })

  it.each([
    'DESTINATION_NOT_CONFIRMED',
    'DESTINATION_ALREADY_FEDERATED',
    'DESTINATION_IS_STAFF',
    'FAILED',
    'NOT_ATTEMPTED',
  ] as const)('records %s as its own dimension value', (outcome) => {
    expect(parse(outcome).Outcome).toBe(outcome)
  })

  it('is a single line, so one log event is one metric', () => {
    expect(buildLinkOutcomeMetric('LINKED', TIMESTAMP)).not.toContain('\n')
  })

  it('carries nothing beyond the metric and its dimension', () => {
    // A dimension value is published and retained, so an email or a provider subject reaching here would be
    // PII in the worst place. Asserting the exact key set is what stops one being added casually.
    expect(Object.keys(parse('LINKED')).sort()).toEqual(['FederatedLinkOutcome', 'Outcome', '_aws'])
  })
})
