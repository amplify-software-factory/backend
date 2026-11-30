import { ListDataSourcesCommand, type ListDataSourcesCommandOutput } from '@aws-sdk/client-appsync'
import { DynamoDBClient } from '@aws-sdk/client-dynamodb'
import { DeleteCommand, DynamoDBDocumentClient, QueryCommand } from '@aws-sdk/lib-dynamodb'
import { appsyncClient, findApiId } from './appsync.mts'
import type { Target } from './target.mts'

interface Entry {
  label: string
  undo: () => Promise<unknown>
}

export interface Ledger {
  /** Delete rows the API cannot remove (a thread, an organization), by recorded key only, never a scan. */
  deleteRows: (model: string, ids: string[]) => void
  /** Delete every row of `model` whose `key` is `value`, read through its index: a keyed query, never a scan. */
  deleteRowsWhere: (model: string, index: { key: string; name: string }, value: string) => void
  onCleanup: (label: string, undo: () => Promise<unknown>) => void
  run: (keep: boolean) => Promise<{ failed: string[]; undone: number }>
}

const MAX_DATA_SOURCE_PAGES = 20
const MAX_ROW_PAGES = 10

async function resolveTableNames(target: Target): Promise<Map<string, string>> {
  const appsync = appsyncClient(target)
  const apiId = await findApiId(target)
  let nextToken: string | undefined
  const tables = new Map<string, string>()
  for (let page = 0; page < MAX_DATA_SOURCE_PAGES; page += 1) {
    const listed: ListDataSourcesCommandOutput = await appsync.send(
      new ListDataSourcesCommand({ apiId, nextToken }),
    )
    for (const source of listed.dataSources ?? []) {
      const tableName = source.dynamodbConfig?.tableName
      if (tableName) {
        tables.set(tableName.split('-')[0], tableName)
      }
    }
    nextToken = listed.nextToken
    if (!nextToken) {
      break
    }
  }
  return tables
}

async function deleteIds(
  documentClient: DynamoDBDocumentClient,
  tableName: string,
  ids: string[],
): Promise<void> {
  for (const id of ids) {
    await documentClient.send(new DeleteCommand({ Key: { id }, TableName: tableName }))
  }
}

/** Pages through one index query and deletes each page's rows; the index reaches them, so no scan. */
async function deleteRowsWhereKey(
  documentClient: DynamoDBDocumentClient,
  tableName: string,
  index: { key: string; name: string },
  value: string,
): Promise<void> {
  let exclusiveStartKey: Record<string, unknown> | undefined
  for (let page = 0; page < MAX_ROW_PAGES; page += 1) {
    const result = await documentClient.send(
      new QueryCommand({
        ExclusiveStartKey: exclusiveStartKey,
        ExpressionAttributeNames: { '#key': index.key },
        ExpressionAttributeValues: { ':value': value },
        IndexName: index.name,
        KeyConditionExpression: '#key = :value',
        ProjectionExpression: 'id',
        TableName: tableName,
      }),
    )
    await deleteIds(
      documentClient,
      tableName,
      (result.Items ?? []).map((item) => String(item.id)),
    )
    exclusiveStartKey = result.LastEvaluatedKey
    if (!exclusiveStartKey) {
      break
    }
  }
}

async function runCleanup(
  entries: Entry[],
  keep: boolean,
): Promise<{ failed: string[]; undone: number }> {
  const pending = entries.splice(0).reverse()
  if (keep) {
    console.log(`\n📌 --keep: left in place (${pending.length}):`)
    for (const entry of pending) {
      console.log(`  - ${entry.label}`)
    }
    return { failed: [], undone: 0 }
  }
  const failed: string[] = []
  for (const entry of pending) {
    await entry.undo().catch((error: unknown) => {
      failed.push(entry.label)
      console.log(`  ⚠️  cleanup failed: ${entry.label} · ${String(error)}`)
    })
  }
  return { failed, undone: pending.length - failed.length }
}

export function createLedger(target: Target): Ledger {
  const entries: Entry[] = []
  let tableNames: Promise<Map<string, string>> | null = null
  const documentClient = DynamoDBDocumentClient.from(
    new DynamoDBClient({ region: target.outputs.auth.aws_region }),
  )

  const onCleanup = (label: string, undo: () => Promise<unknown>) => {
    entries.push({ label, undo })
  }
  const tableFor = async (model: string): Promise<string> => {
    tableNames ??= resolveTableNames(target)
    const tableName = (await tableNames).get(model)
    if (!tableName) {
      throw new Error(`no table for ${model}`)
    }
    return tableName
  }

  return {
    deleteRows: (model, ids) =>
      onCleanup(`${model} rows ${ids.join(', ')}`, async () =>
        deleteIds(documentClient, await tableFor(model), ids),
      ),
    deleteRowsWhere: (model, index, value) =>
      onCleanup(`${model} rows where ${index.key} = ${value}`, async () =>
        deleteRowsWhereKey(documentClient, await tableFor(model), index, value),
      ),
    onCleanup,
    run: (keep) => runCleanup(entries, keep),
  }
}
