/**
 * The one error a route throws for a refusal a caller can act on, and the envelope it becomes on the wire.
 *
 * ```ts
 * throw apiError('USER_NOT_FOUND', { details: { userId } })
 * throw argumentRequired('targetUserId')
 * ```
 *
 * Anything else a route throws is a fault: `serveRoute` returns it as `INTERNAL` and logs it in full.
 */
import { API_ERRORS, type ApiErrorCategory, type ApiErrorCode } from './api-error-catalog'

/** One argument at fault. `message` is the code's catalog text. */
interface FieldError {
  code: ApiErrorCode
  field: string
  message: string
}

export interface ApiErrorOptions {
  /** Small and ours only: ids, limits, allowed values, current state. Never user-supplied text. */
  details?: Record<string, unknown>
  fieldErrors?: readonly { code: ApiErrorCode; field: string }[]
  retryAfterSeconds?: number
}

/** The `errorInfo` half of a GraphQL error, as every operation returns it. */
interface ApiErrorInfo {
  category: ApiErrorCategory
  details: Record<string, unknown> | null
  /** Null until a page documents the codes. */
  docsUrl: null
  fieldErrors: FieldError[] | null
  hint: string
  requestId: string | null
  retryAfterSeconds: number | null
  retryable: boolean
}

/** What the Lambda hands the APPSYNC_JS resolver, which raises it with `util.error`. */
export interface ApiErrorEnvelope {
  errorInfo: ApiErrorInfo
  errorType: ApiErrorCode
  message: string
}

export class ApiError extends Error {
  readonly code: ApiErrorCode
  readonly options: ApiErrorOptions

  constructor(code: ApiErrorCode, options: ApiErrorOptions = {}) {
    // `CODE: message`, so a guest field still on `a.handler.function` surfaces the code when this propagates.
    super(`${code}: ${API_ERRORS[code].message}`)
    this.code = code
    this.name = 'ApiError'
    this.options = options
  }
}

/** A refusal with its catalog code. Throw the result. */
export function apiError(code: ApiErrorCode, options?: ApiErrorOptions): ApiError {
  return new ApiError(code, options)
}

/** A refusal naming the one argument at fault. */
export function argumentError(
  code: ApiErrorCode,
  field: string,
  details?: Record<string, unknown>,
): ApiError {
  return apiError(code, { details, fieldErrors: [{ code, field }] })
}

/** `ARGUMENT_REQUIRED` for one missing argument. */
export function argumentRequired(field: string): ApiError {
  return argumentError('ARGUMENT_REQUIRED', field)
}

/** The wire shape of a refusal or fault. `requestId` is the Lambda's `awsRequestId`. */
export function buildErrorEnvelope(error: ApiError, requestId: string | null): ApiErrorEnvelope {
  const definition = API_ERRORS[error.code]
  const { details, fieldErrors, retryAfterSeconds } = error.options
  return {
    errorInfo: {
      category: definition.category,
      details: details ?? null,
      docsUrl: null,
      fieldErrors:
        fieldErrors?.map(({ code, field }) => ({
          code,
          field,
          message: API_ERRORS[code].message,
        })) ?? null,
      hint: definition.hint,
      requestId,
      retryAfterSeconds: retryAfterSeconds ?? null,
      retryable: definition.retryable,
    },
    errorType: error.code,
    message: definition.message,
  }
}

/** Whether an unknown thrown value is a catalogued refusal rather than a fault. */
export function isApiError(error: unknown): error is ApiError {
  return error instanceof ApiError
}
