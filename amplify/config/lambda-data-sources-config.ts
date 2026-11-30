/**
 * One AppSync Lambda data source per operation-serving Lambda, shared by all of that Lambda's fields.
 *
 * This is what keeps the API off `FunctionDirectiveStack`'s 500-resource cap: `a.handler.function` builds a
 * role, policy and data source *per field*; here they exist once per Lambda, and a field costs only its resolver
 * and function configuration (`data/invoke-lambda.ts`), both in the data stack.
 *
 * ─── Trimming each custom resolver's `DependsOn` ───
 *
 * Amplify makes every `a.handler.custom` resolver and function configuration depend on the whole data construct:
 * every model's nested stack, the codegen bucket, the IAM policies and **every data source**: about 9 KB per
 * field, growing with each data source added. Forty fields at that size push the data stack's template past
 * CloudFormation's 1 MB limit. Each only needs the schema (its field must exist) and its own data source; the
 * resolver's `GetAtt` on its function configuration orders that pair on its own.
 *
 */
import { type CfnElement, Stack } from 'aws-cdk-lib'
import { CfnFunctionConfiguration, CfnResolver } from 'aws-cdk-lib/aws-appsync'
import type { IFunction } from 'aws-cdk-lib/aws-lambda'
import type { Construct } from 'constructs'
import { type LambdaDataSource, toDataSourceName } from '../data/invoke-lambda'

/** The slice of `backend.data` this module uses. */
export interface DataResources {
  addLambdaDataSource(id: string, lambdaFunction: IFunction): { ds: CfnElement }
  readonly resources: { readonly cfnResources: { readonly cfnGraphqlSchema: CfnElement } }
  readonly stack: Construct
}

interface SetupLambdaDataSourcesProps {
  /** `backend.data`. */
  readonly data: DataResources
  /** Every Lambda in `LAMBDA_DATA_SOURCES`, so a schema reference can never name a missing data source. */
  readonly lambdas: Readonly<Record<LambdaDataSource, IFunction>>
}

function logicalIdOf(element: CfnElement): string {
  return Stack.of(element).resolve(element.logicalId) as string
}

function trimCustomResolverDependencies(
  data: DataResources,
  dataSourceIds: Map<string, string>,
): void {
  const schemaId = logicalIdOf(data.resources.cfnResources.cfnGraphqlSchema)
  const functionIds = new Set<string>()
  for (const child of data.stack.node.children) {
    if (child instanceof CfnFunctionConfiguration) {
      const dataSourceId = dataSourceIds.get(child.dataSourceName)
      if (dataSourceId) {
        child.addOverride('DependsOn', [dataSourceId, schemaId])
        functionIds.add(logicalIdOf(child))
      }
    }
  }
  for (const child of data.stack.node.children) {
    if (child instanceof CfnResolver) {
      const pipeline = JSON.stringify(Stack.of(child).resolve(child.pipelineConfig) ?? {})
      if ([...functionIds].some((functionId) => pipeline.includes(`"${functionId}"`))) {
        child.addOverride('DependsOn', [schemaId])
      }
    }
  }
}

/** Register each Lambda's shared data source under the name `invokeLambda` references. */
export function setupLambdaDataSources({ data, lambdas }: SetupLambdaDataSourcesProps): void {
  const dataSourceIds = new Map<string, string>()
  for (const [lambda, lambdaFunction] of Object.entries(lambdas) as [
    LambdaDataSource,
    IFunction,
  ][]) {
    const name = toDataSourceName(lambda)
    const dataSource = data.addLambdaDataSource(name, lambdaFunction)
    dataSourceIds.set(name, logicalIdOf(dataSource.ds))
  }
  trimCustomResolverDependencies(data, dataSourceIds)
}
