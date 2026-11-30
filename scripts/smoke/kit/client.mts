import type { Target } from './target.mts'

interface GraphqlError {
  errorInfo?: Record<string, unknown> | null
  errorType?: string
  message: string
  path?: unknown[]
}

export interface GraphqlResult<T> {
  data?: T | null
  errors?: GraphqlError[]
}

export type Gql = <T = Record<string, unknown>>(
  authorization: string | null,
  query: string,
  variables?: Record<string, unknown>,
) => Promise<GraphqlResult<T>>

/** `null` authorization sends no credentials at all: AppSync answers an unauthenticated caller with 401. */
export function createGql({ outputs }: Target): Gql {
  return async (authorization, query, variables = {}) => {
    const headers: Record<string, string> = { 'content-type': 'application/json' }
    if (authorization) {
      headers.authorization = authorization
    }
    const response = await fetch(outputs.data.url, {
      body: JSON.stringify({ query, variables }),
      headers,
      method: 'POST',
    })
    return (await response.json()) as GraphqlResult<never>
  }
}

/** Read until `done` or the attempts run out: for an index that lags its table. */
export async function poll<T>(
  read: () => Promise<T>,
  done: (value: T) => boolean,
  { attempts = 10, delayMs = 2000 }: { attempts?: number; delayMs?: number } = {},
): Promise<T> {
  let value = await read()
  for (let attempt = 1; attempt < attempts && !done(value); attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, delayMs))
    value = await read()
  }
  return value
}
