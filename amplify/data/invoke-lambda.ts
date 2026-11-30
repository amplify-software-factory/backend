/**
 * The handler every Lambda-backed operation declares: `.handler(invokeLambda('manageRelationship'))`.
 *
 * One AppSync data source per Lambda (`config/lambda-data-sources-config.ts`), shared by all of its operations,
 * and one passthrough JS resolver (`./invoke-lambda-resolver.js`) that carries the API error protocol. Never
 * `a.handler.function` for a new field: it costs six `FunctionDirectiveStack` resources per field and cannot
 * return `errorInfo`. The one exception is a field with `allow.guest()`, which Amplify forces onto it.
 */
import { a } from '@aws-amplify/backend'

/** One per Lambda that serves an operation, by its `defineBackend` key. The data source is `<Name>DataSource`. */
export const LAMBDA_DATA_SOURCES = [
  'ensureUserRecord',
  'manageAccount',
  'manageLegalAcceptance',
  'manageOrganization',
] as const

export type LambdaDataSource = (typeof LAMBDA_DATA_SOURCES)[number]

/** The data-source name `config/lambda-data-sources-config.ts` registers for a Lambda. */
export function toDataSourceName(lambda: LambdaDataSource): string {
  return `${lambda.charAt(0).toUpperCase()}${lambda.slice(1)}DataSource`
}

/** A custom handler on the Lambda's shared data source, through the protocol resolver. */
export function invokeLambda(lambda: LambdaDataSource) {
  // `entry` resolves against this file, so the resolver path holds for every operations file.
  return a.handler.custom({
    dataSource: toDataSourceName(lambda),
    entry: './invoke-lambda-resolver.js',
  })
}
