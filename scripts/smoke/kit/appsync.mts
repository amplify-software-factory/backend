import {
  AppSyncClient,
  ListGraphqlApisCommand,
  type ListGraphqlApisCommandOutput,
} from '@aws-sdk/client-appsync'
import type { Target } from './target.mts'

const MAX_API_PAGES = 5

export function appsyncClient(target: Target): AppSyncClient {
  return new AppSyncClient({ region: target.outputs.auth.aws_region })
}

export async function findApiId(target: Target): Promise<string> {
  const appsync = appsyncClient(target)
  let nextToken: string | undefined
  for (let page = 0; page < MAX_API_PAGES; page += 1) {
    const listed: ListGraphqlApisCommandOutput = await appsync.send(
      new ListGraphqlApisCommand({ nextToken }),
    )
    const apiId = listed.graphqlApis?.find(
      (api) => api.uris?.GRAPHQL === target.outputs.data.url,
    )?.apiId
    if (apiId) {
      return apiId
    }
    nextToken = listed.nextToken
    if (!nextToken) {
      break
    }
  }
  throw new Error(`no AppSync API serves ${target.outputs.data.url}`)
}
