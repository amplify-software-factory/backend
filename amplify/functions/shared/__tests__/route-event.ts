// `fieldName` and failed 18 tests; one lacking `envelope` passes on the wrong wire. Pinned to the resolver by
// route-event.test.ts.

export interface RouteEventOptions {
  envelope?: boolean
  headers?: Record<string, string>
  identity?: unknown
}

export interface Refusal {
  /** `null` on a guest field's `CODE: message`, which carries no category. */
  category: string | null
  code: string
}

interface Envelope {
  data?: unknown
  error?: { errorInfo?: { category?: string }; errorType?: string; message?: string }
}

export const ROUTE_CONTEXT = { awsRequestId: 'request-1', functionName: 'test' } as never

/** `typeName` and `source` are sent too, but no route reads them. */
export function routeEvent(
  fieldName: string,
  args: Record<string, unknown> = {},
  { envelope = true, headers = {}, identity = null }: RouteEventOptions = {},
): Record<string, unknown> {
  return {
    arguments: args,
    ...(envelope ? { envelope: true } : {}),
    fieldName,
    identity,
    request: { headers },
  }
}

/** The data of an envelope, or a thrown refusal carrying its `code` and `category`. */
export async function unwrapEnvelope(result: unknown): Promise<unknown> {
  const { data, error } = ((await result) ?? {}) as Envelope

  if (error) {
    throw Object.assign(new Error(`${error.errorType}: ${error.message}`), {
      category: error.errorInfo?.category ?? null,
      code: error.errorType,
    })
  }

  return data
}

function readRefusal(error: unknown): Refusal | undefined {
  const thrown = error as { category?: string | null; code?: string; message?: string }

  if (typeof thrown?.code === 'string' && thrown.category !== undefined) {
    return { category: thrown.category, code: thrown.code }
  }

  const code = /^([A-Z][A-Z0-9_]+): /.exec(thrown?.message ?? '')?.[1]
  return code ? { category: null, code } : undefined
}

/**
 * The refusal a handler answered, from an `{ error }` envelope, an unwrapped one, or a guest field's thrown
 * `CODE: message`. Throws when it answered data.
 */
export async function refusalOf(result: unknown): Promise<Refusal> {
  let answered: Envelope

  try {
    answered = ((await result) ?? {}) as Envelope
  } catch (error) {
    const refusal = readRefusal(error)
    if (!refusal) {
      throw error
    }
    return refusal
  }

  if (!answered.error?.errorType) {
    throw new Error(`expected a refusal, got ${JSON.stringify(answered)?.slice(0, 300)}`)
  }

  return { category: answered.error.errorInfo?.category ?? null, code: answered.error.errorType }
}
