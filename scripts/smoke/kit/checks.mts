import type { GraphqlResult } from './client.mts'

const failures: string[] = []
let passed = 0

export function check(label: string, ok: boolean, observed?: unknown): void {
  if (ok) {
    passed += 1
    console.log(`  PASS ${label}`)
    return
  }
  failures.push(label)
  console.log(`  FAIL ${label} · observed=${JSON.stringify(observed)?.slice(0, 600)}`)
}

export function checkError(
  label: string,
  result: GraphqlResult<unknown>,
  code: string,
  category: string,
): void {
  const error = result.errors?.[0]
  const info = error?.errorInfo as Record<string, unknown> | undefined
  check(
    `${label} → ${code}`,
    error?.errorType === code &&
      info?.category === category &&
      typeof info?.hint === 'string' &&
      typeof info?.retryable === 'boolean',
    result.errors ?? result.data,
  )
}

/** AppSync's own refusal of a caller with no valid credentials: it never reaches a Lambda, so it has no envelope. */
export function checkUnauthorized(label: string, result: GraphqlResult<unknown>): void {
  check(
    `${label} → UnauthorizedException`,
    result.errors?.[0]?.errorType === 'UnauthorizedException',
    result.errors ?? result.data,
  )
}

export function dataOf<T>(label: string, result: GraphqlResult<T>): T | null {
  if (result.errors?.length || !result.data) {
    check(label, false, result.errors ?? result)
    return null
  }
  return result.data
}

export function summary(): { failures: string[]; passed: number } {
  return { failures: [...failures], passed }
}
