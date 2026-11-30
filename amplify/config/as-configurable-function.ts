/**
 * Narrows a Lambda to the one member the config modules need: `addEnvironment`.
 *
 * Amplify types `resources.lambda` as `IFunction`, which omits `addEnvironment`. That member is on CDK's concrete
 * `Function`, and Amplify's own Gen 2 recipes call it on this value. So the widening is Amplify's, not a sign the call
 * is wrong. The concrete type cannot be imported: it arrives from a package Amplify pulls in transitively, and pnpm's
 * isolated linker resolves only what a package declares.
 *
 * A structural type couples this to the one member it uses. Every config module that injects environment variables
 * narrows through here, so the cast is written and explained once.
 *
 * WARNING: **a structural type typechecks whether or not Amplify still behaves this way.** If `addEnvironment`
 * disappears upstream, the failure appears at synth, not here. That is the cost of the workaround, and the reason the
 * type stays as small as it can be.
 */
import type { IFunction } from 'aws-cdk-lib/aws-lambda'

type ConfigurableFunction = IFunction & {
  addEnvironment(key: string, value: string): unknown
}

/** Narrow a Lambda to the one member that sets its environment variables. */
export function asConfigurableFunction(fn: IFunction): ConfigurableFunction {
  return fn as ConfigurableFunction
}
