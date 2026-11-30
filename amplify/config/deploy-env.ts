// The branch is the environment: ENVIRONMENT is AWS_BRANCH (main or prod), or sandbox for ampx sandbox.
// WARNING: any other branch throws at synth, before anything deploys. Keep this fail-closed check.
// ENVIRONMENT also tags every Lambda log line. IS_PRODUCTION guards prod data: data-protection-config, storage keepOnDelete, dead-letter queue removal.

// The Node `process` global is not in the tsconfig Amplify Gen 2 ships for `amplify/`.
declare const process: { env: Record<string, string | undefined> }

const deployTimeEnv = process.env

const DEPLOYABLE_BRANCHES = ['main', 'prod'] as const

type DeployEnvironment = (typeof DEPLOYABLE_BRANCHES)[number] | 'sandbox'

function resolveEnvironment(branch: string | undefined): DeployEnvironment {
  if (!branch) {
    return 'sandbox'
  }

  const deployable = DEPLOYABLE_BRANCHES.find((name) => name === branch)

  if (!deployable) {
    throw new Error(
      `Branch '${branch}' is not an environment; only ${DEPLOYABLE_BRANCHES.join(' and ')} deploy.`,
    )
  }

  return deployable
}

/** `main`, `prod`, or `sandbox`. */
export const ENVIRONMENT = resolveEnvironment(deployTimeEnv.AWS_BRANCH)

/** True only on `prod`. Drives RETAIN-versus-DESTROY removal policies and data protection. */
export const IS_PRODUCTION = ENVIRONMENT === 'prod'
