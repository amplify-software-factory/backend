import { describe, expect, it } from 'vitest'
import { ONBOARDING_STEPS } from '../../../data/enum-values'
import { advanceOnboardingProgress, readOnboardingStep } from '../onboarding-policy'

const NOW = '2026-11-23T10:00:00.000Z'
const FIRST_STEP = ONBOARDING_STEPS[0]
const LAST_STEP = ONBOARDING_STEPS[ONBOARDING_STEPS.length - 1]
describe('readOnboardingStep', () => {
  it('reads a known step and refuses any other value', () => {
    expect(readOnboardingStep(FIRST_STEP)).toBe(FIRST_STEP)
    expect(() => readOnboardingStep('NOT_A_STEP')).toThrow()
  })
})
describe('advanceOnboardingProgress', () => {
  it('starts onboarding on the first save', () => {
    expect(advanceOnboardingProgress({ status: 'NOT_STARTED' }, FIRST_STEP, NOW)).toEqual({
      furthestStep: FIRST_STEP,
      startedAt: NOW,
      status: 'IN_PROGRESS',
    })
  })

  it('keeps the furthest step when the user goes back', () => {
    const progress = advanceOnboardingProgress(
      { furthestStep: LAST_STEP, startedAt: 'earlier', status: 'IN_PROGRESS' },
      FIRST_STEP,
      NOW,
    )
    expect(progress.furthestStep).toBe(LAST_STEP)
    expect(progress.startedAt).toBe('earlier')
  })

  it('resumes a skipped onboarding and keeps the latest skip time', () => {
    const progress = advanceOnboardingProgress(
      { lastSkippedAt: 'earlier', status: 'SKIPPED' },
      LAST_STEP,
      NOW,
    )
    expect(progress).toMatchObject({ lastSkippedAt: 'earlier', status: 'IN_PROGRESS' })
  })

  it('never moves a completed onboarding', () => {
    expect(advanceOnboardingProgress({ status: 'COMPLETED' }, FIRST_STEP, NOW).status).toBe(
      'COMPLETED',
    )
  })
})
