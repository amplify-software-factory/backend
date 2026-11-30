/**
 * `setupLambdaDataSources` against a small stand-in for `backend.data`: the same CDK constructs Amplify builds
 * (schema, data source, function configuration, pipeline resolver), synthesized for real.
 *
 * Two promises are checked, because both are what keeps the API off CloudFormation's limits:
 *   1. every Lambda in `LAMBDA_DATA_SOURCES` gets exactly one shared data source, under the name `invokeLambda`
 *      points at;
 *   2. each custom resolver and function configuration depends only on the schema and its own data source,
 *      instead of the whole data construct (about 9 KB of `DependsOn` per field, which would break the 1 MB
 *      template limit near forty fields).
 *
 * What this cannot see is Amplify's own `DependsOn` on the real construct: `pnpm synth:check` synthesizes the
 * real backend, and `function-directive-stack-limit.md` records the measured numbers.
 */
import { App, Stack } from 'aws-cdk-lib'
import { Template } from 'aws-cdk-lib/assertions'
import {
  CfnDataSource,
  CfnFunctionConfiguration,
  CfnGraphQLSchema,
  CfnResolver,
} from 'aws-cdk-lib/aws-appsync'
import { Code, Function as LambdaFunction, Runtime } from 'aws-cdk-lib/aws-lambda'
import { describe, expect, it } from 'vitest'
import { LAMBDA_DATA_SOURCES, toDataSourceName } from '../../data/invoke-lambda'
import { type DataResources, setupLambdaDataSources } from '../lambda-data-sources-config'

const API_ID = 'api-1'

function buildStack() {
  const stack = new Stack(new App(), 'Data')
  const schema = new CfnGraphQLSchema(stack, 'Schema', {
    apiId: API_ID,
    definition: 'type Query { noop: String }',
  })
  const lambdas = Object.fromEntries(
    LAMBDA_DATA_SOURCES.map((key) => [
      key,
      new LambdaFunction(stack, `${key}Lambda`, {
        code: Code.fromInline('exports.handler = async () => ({})'),
        handler: 'index.handler',
        runtime: Runtime.NODEJS_22_X,
      }),
    ]),
  ) as Record<(typeof LAMBDA_DATA_SOURCES)[number], LambdaFunction>
  const data: DataResources = {
    addLambdaDataSource: (id, lambdaFunction) => ({
      ds: new CfnDataSource(stack, id, {
        apiId: API_ID,
        lambdaConfig: { lambdaFunctionArn: lambdaFunction.functionArn },
        name: id,
        type: 'AWS_LAMBDA',
      }),
    }),
    resources: { cfnResources: { cfnGraphqlSchema: schema } },
    stack,
  }
  return { data, lambdas, schema, stack }
}

/** A field as Amplify builds it: a function configuration on the data source, and a pipeline resolver over it. */
function addField(stack: Stack, fieldName: string, dataSourceName: string, bloat: Stack | object) {
  const functionConfiguration = new CfnFunctionConfiguration(stack, `Fn${fieldName}`, {
    apiId: API_ID,
    dataSourceName,
    functionVersion: '2018-05-29',
    name: `Fn${fieldName}`,
  })
  const resolver = new CfnResolver(stack, `Resolver${fieldName}`, {
    apiId: API_ID,
    fieldName,
    kind: 'PIPELINE',
    pipelineConfig: { functions: [functionConfiguration.attrFunctionId] },
    typeName: 'Mutation',
  })
  // What Amplify does: every custom resolver depends on the whole data construct.
  functionConfiguration.node.addDependency(bloat as never)
  resolver.node.addDependency(bloat as never)
  return { functionConfiguration, resolver }
}

/** A synthesized resource's `DependsOn`, read by index: the key is CloudFormation's, not ours. */
function readDependsOn(stack: Stack, logicalId: string): string[] {
  const resources = Template.fromStack(stack).toJSON().Resources as Record<
    string,
    Record<string, unknown>
  >
  return (resources[logicalId].DependsOn as string[] | undefined) ?? []
}

// The first synth loads aws-cdk-lib, which takes over the 5 s default while pre-push runs synth and typecheck too.
const CDK_SYNTH_TIMEOUT_MS = 30_000

describe('setupLambdaDataSources', { timeout: CDK_SYNTH_TIMEOUT_MS }, () => {
  it('registers one data source per Lambda, under the name invokeLambda points at', () => {
    const { data, lambdas, stack } = buildStack()
    setupLambdaDataSources({ data, lambdas })
    const template = Template.fromStack(stack)
    const names = Object.values(template.findResources('AWS::AppSync::DataSource')).map(
      (resource) => (resource.Properties as Record<string, unknown>).Name,
    )
    expect(names.sort()).toEqual(LAMBDA_DATA_SOURCES.map(toDataSourceName).sort())
  })

  it('trims each custom resolver and function configuration to the schema and its own data source', () => {
    const { data, lambdas, schema, stack } = buildStack()
    const bloat = new LambdaFunction(stack, 'Bloat', {
      code: Code.fromInline('exports.handler = async () => ({})'),
      handler: 'index.handler',
      runtime: Runtime.NODEJS_22_X,
    })
    const key = LAMBDA_DATA_SOURCES[0]
    const { functionConfiguration, resolver } = addField(
      stack,
      'doThing',
      toDataSourceName(key),
      bloat,
    )
    setupLambdaDataSources({ data, lambdas })
    const schemaId = stack.resolve(schema.logicalId) as string
    const dataSourceId = Object.keys(
      Template.fromStack(stack).findResources('AWS::AppSync::DataSource'),
    ).find((id) => id.includes(toDataSourceName(key))) as string
    expect(readDependsOn(stack, stack.resolve(functionConfiguration.logicalId) as string)).toEqual([
      dataSourceId,
      schemaId,
    ])
    expect(readDependsOn(stack, stack.resolve(resolver.logicalId) as string)).toEqual([schemaId])
  })

  it('leaves a resolver that is not over one of our data sources alone', () => {
    const { data, lambdas, stack } = buildStack()
    const bloat = new LambdaFunction(stack, 'Bloat', {
      code: Code.fromInline('exports.handler = async () => ({})'),
      handler: 'index.handler',
      runtime: Runtime.NODEJS_22_X,
    })
    const { resolver } = addField(stack, 'generated', 'SomeModelDataSource', bloat)
    setupLambdaDataSources({ data, lambdas })
    const dependsOn = readDependsOn(stack, stack.resolve(resolver.logicalId) as string)
    expect(dependsOn.some((id) => id.startsWith('Bloat'))).toBe(true)
  })
})
