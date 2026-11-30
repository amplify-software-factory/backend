/**
 * The pure rules for onboarding's progress: which step a save names, and how far onboarding has come.
 */
import { ONBOARDING_STEPS, type OnboardingStep } from '../../data/enum-values'
import { argumentError } from '../shared/api-error'
import { isOneOf } from '../shared/is-one-of'
import type { OnboardingProgressRecord } from './organization-store'
export function readOnboardingStep(raw: unknown): OnboardingStep {
  if (!isOneOf(ONBOARDING_STEPS, raw)) {
    throw argumentError('ARGUMENT_INVALID', 'onboardingStep', { problem: 'not a known value' })
  }
  return raw
}
/**
 * The progress after an onboarding save from `step`: started, resumed from `SKIPPED`, and the furthest step kept.
 * `COMPLETED` is final.
 */
export function advanceOnboardingProgress(
  current: OnboardingProgressRecord | undefined,
  step: OnboardingStep,
  now: string,
): OnboardingProgressRecord {
  const furthestStepIndex = Math.max(
    current?.furthestStep ? ONBOARDING_STEPS.indexOf(current.furthestStep) : -1,
    ONBOARDING_STEPS.indexOf(step),
  )
  return {
    ...current,
    furthestStep: ONBOARDING_STEPS[furthestStepIndex],
    startedAt: current?.startedAt ?? now,
    status: current?.status === 'COMPLETED' ? 'COMPLETED' : 'IN_PROGRESS',
  }
}
