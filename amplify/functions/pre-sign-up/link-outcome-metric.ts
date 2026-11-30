/**
 * A CloudWatch metric for every linking outcome, emitted as a log line.
 *
 * A refusal is caught, so Lambda's `Errors` metric never moves and nothing records that it happened — and a
 * rising `DESTINATION_NOT_CONFIRMED` rate is a security signal. Two obvious fixes were both wrong here:
 *
 * - **A `PlatformCounter` write** would put an auth-stack function on a data table, which is the
 *   circular-dependency risk that cost the `User` row its post-confirmation trigger. This function
 * - **A CloudWatch log metric filter** needs the log group to exist at deploy time, and a Lambda log group is
 *   created on first invocation.
 *
 * **Embedded Metric Format needs neither.** CloudWatch converts a log line in this shape into a real custom
 * metric — no infrastructure, no data dependency, and dimensioned, which is what makes the breakdown by
 * outcome possible.
 *
 * NOTE: **there is no alarm on it yet, because the commonest cause of `DESTINATION_NOT_CONFIRMED` is benign.**
 * Somebody starts an email sign-up, abandons it before confirming, then taps *Continue with Google* — same
 * address, unconfirmed row, refused. From inside this Lambda that is indistinguishable from an attacker who
 * pre-registered the address, so a threshold invented now would either page on ordinary user behaviour or sit
 * above anything real.
 *
 * TODO: set that threshold once the first federated sign-ins have run, and add the alarm in
 * `config/alarms-config.ts` beside the two that already exist.
 */

import { projectConfig } from '../../config/project-config'
import type { LinkRefusal } from './link-policy'

/**
 * Every outcome, including the successful one.
 *
 * `LINKED` is here so the refusals have a denominator — a refusal count with no idea how many sign-ins
 * happened is a number nobody can act on.
 */
export type LinkOutcome = 'FAILED' | 'LINKED' | 'NOT_ATTEMPTED' | LinkRefusal

const METRIC_NAME = 'FederatedLinkOutcome'

/** Grouped under the product rather than the function, so a second auth metric joins it. */
const METRIC_NAMESPACE = `${projectConfig.metricNamespace}/Auth`

/**
 * The Embedded Metric Format payload CloudWatch reads.
 *
 * Exported separately from the emit so a test can assert the shape: it is easy to write a payload that logs
 * fine and produces no metric, and the failure is silent.
 */
export function buildLinkOutcomeMetric(outcome: LinkOutcome, timestamp: number): string {
  return JSON.stringify({
    _aws: {
      CloudWatchMetrics: [
        {
          Dimensions: [['Outcome']],
          Metrics: [{ Name: METRIC_NAME, Unit: 'Count' }],
          Namespace: METRIC_NAMESPACE,
        },
      ],
      Timestamp: timestamp,
    },
    [METRIC_NAME]: 1,
    Outcome: outcome,
  })
}

/**
 * Record one linking outcome.
 *
 * WARNING: **nothing identifying goes in here.** An EMF dimension becomes a CloudWatch dimension value, so an
 * email or a provider subject would be published into metric names and kept far longer than a log line. The
 * outcome is a closed set of constants, and it must stay that way.
 */
export function emitLinkOutcome(outcome: LinkOutcome): void {
  console.log(buildLinkOutcomeMetric(outcome, Date.now()))
}
