/**
 * Every alarm in this backend and the topic they publish to. Nothing calls `setupAlarms` yet, so none exist.
 *
 * Each alarm is a billed CloudWatch alarm, which is why they are off. `backend.ts` holds the one call that
 * turns them on.
 *
 * ─── What is deliberately not here ───
 *
 * NOTE: **no subscription, and it is deferred rather than forgotten.** A topic with no subscriber still
 * collects notifications and still shows state in the console, but it pages nobody. No feature and no Lambda
 * reads the topic, so this is a missing destination, not a missing dependency. Which alarms deserve to reach a
 * person is undecided: `threshold: 0` below is right for seven functions and wrong for thirty. The **Backend
 * observability** entry in `.kiro/steering/deferred-decisions.md` holds the decision.
 *
 * NOTE: **no log-based metric filter.** These alarms watch Lambda's own metrics, which exist whether or not
 * the function has run. A filter on a log line needs the log group to exist at deploy time, and a Lambda log
 * group is created on the first invocation. Adding one is a follow-up.
 */

import { Duration } from 'aws-cdk-lib'
import { Alarm, ComparisonOperator, Metric, TreatMissingData } from 'aws-cdk-lib/aws-cloudwatch'
import { SnsAction } from 'aws-cdk-lib/aws-cloudwatch-actions'
import type { IFunction } from 'aws-cdk-lib/aws-lambda'
import { Topic } from 'aws-cdk-lib/aws-sns'
import type { IQueue } from 'aws-cdk-lib/aws-sqs'
import type { Construct } from 'constructs'
import { projectConfig } from './project-config'

/** A thing to watch, and the PascalCase label its alarm's construct id is built from. */
interface AlarmTarget<T> {
  readonly label: string
  readonly target: T
}

interface SetupAlarmsProps {
  readonly deadLetterQueues: readonly AlarmTarget<IQueue>[]
  readonly functions: readonly AlarmTarget<IFunction>[]
  /** Every Lambda that serves operations through `serveRoute`: its faults come back as `INTERNAL`, not a throw. */
  readonly routeFunctions: readonly AlarmTarget<IFunction>[]
  /**
   * A stack nothing else references — `backend.createStack('observability')`.
   *
   * WARNING: **never `backend.data.stack`.** See `createAlarmTopic`.
   */
  readonly scope: Construct
}

/** Period every alarm below evaluates over. One window, so no alarm is quieter than its neighbour. */
const ALARM_PERIOD_MINUTES = 5

// Alarm when a function throws at all: one error fires it.
// Missing data is not a fault: an idle function reports nothing (NOT_BREACHING).
function alarmOnFunctionErrors(alarmTopic: Topic, { label, target }: AlarmTarget<IFunction>): void {
  const alarm = new Alarm(target.stack, `${label}ErrorsAlarm`, {
    alarmDescription: `${label} threw at least once. An account may be missing a record it needs.`,
    comparisonOperator: ComparisonOperator.GREATER_THAN_THRESHOLD,
    evaluationPeriods: 1,
    metric: target.metricErrors({ period: Duration.minutes(ALARM_PERIOD_MINUTES) }),
    threshold: 0,
    treatMissingData: TreatMissingData.NOT_BREACHING,
  })

  alarm.addAlarmAction(new SnsAction(alarmTopic))
}

/**
 * Alarm when anything lands in a dead-letter queue.
 *
 * A message here is a stream record that exhausted its retries — work that will not happen unless somebody
 * does something. There is no threshold at which that is acceptable, so one message fires it.
 */
// serveRoute answers a fault as INTERNAL, so Lambda Errors never moves for it. RouteFaults counts those; any count is a bug on our side.
// Refusals a caller can act on are not counted.
function alarmOnRouteFaults(alarmTopic: Topic, { label, target }: AlarmTarget<IFunction>): void {
  const alarm = new Alarm(target.stack, `${label}RouteFaultsAlarm`, {
    alarmDescription: `${label} hit a fault it could not explain to the caller. The log line carries the requestId.`,
    comparisonOperator: ComparisonOperator.GREATER_THAN_THRESHOLD,
    evaluationPeriods: 1,
    metric: new Metric({
      // AWS's PascalCase dimension name, reached by entries so no PascalCase property is declared here.
      dimensionsMap: Object.fromEntries([['FunctionName', target.functionName]]),
      metricName: 'RouteFaults',
      namespace: projectConfig.metricNamespace,
      period: Duration.minutes(ALARM_PERIOD_MINUTES),
      statistic: 'Sum',
    }),
    threshold: 0,
    treatMissingData: TreatMissingData.NOT_BREACHING,
  })
  alarm.addAlarmAction(new SnsAction(alarmTopic))
}

function alarmOnQueueDepth(alarmTopic: Topic, { label, target }: AlarmTarget<IQueue>): void {
  const alarm = new Alarm(target.stack, `${label}DeadLetterAlarm`, {
    alarmDescription: `${label} dropped a record after exhausting retries. It will not be reprocessed.`,
    comparisonOperator: ComparisonOperator.GREATER_THAN_THRESHOLD,
    evaluationPeriods: 1,
    metric: target.metricApproximateNumberOfMessagesVisible({
      period: Duration.minutes(ALARM_PERIOD_MINUTES),
    }),
    threshold: 0,
    treatMissingData: TreatMissingData.NOT_BREACHING,
  })

  alarm.addAlarmAction(new SnsAction(alarmTopic))
}

// WARNING: keep this topic in its own stack. In the data stack, the alarm on preSignUp (an auth-stack resource) closes a
// circular stack reference and the deploy fails. The alarms stay in their target stacks, beside what they watch.
function createAlarmTopic(scope: Construct): Topic {
  return new Topic(scope, 'BackendAlarmTopic', {
    displayName: `${projectConfig.displayName} backend alarms`,
  })
}

/**
 * Create the topic, then one error alarm per function, one fault alarm per route-serving function and one depth
 * alarm per dead-letter queue.
 */
export function setupAlarms({
  deadLetterQueues,
  functions,
  routeFunctions,
  scope,
}: SetupAlarmsProps): void {
  const alarmTopic = createAlarmTopic(scope)

  for (const fn of functions) {
    alarmOnFunctionErrors(alarmTopic, fn)
  }

  for (const fn of routeFunctions) {
    alarmOnRouteFaults(alarmTopic, fn)
  }

  for (const queue of deadLetterQueues) {
    alarmOnQueueDepth(alarmTopic, queue)
  }
}
