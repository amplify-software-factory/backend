/**
 * The structure of the backend, defended from source text: a drift from it is a red test.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { basename, dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { projectConfig } from '../config/project-config'
import { LAMBDA_DATA_SOURCES } from '../data/invoke-lambda'

const AMPLIFY = fileURLToPath(new URL('..', import.meta.url))
const FUNCTIONS = join(AMPLIFY, 'functions')
const SCRIPTS = join(AMPLIFY, '..', 'scripts')
const PROJECT_CONFIG = join(AMPLIFY, 'config', 'project-config.ts')

/**
 * The only fields that may stay on `a.handler.function`: Amplify refuses identity-pool (guest) auth on
 * `a.handler.custom`, so a guest-reachable field cannot use `invokeLambda`. Each costs six
 * `FunctionDirectiveStack` resources, so adding one needs the reason written beside it.
 */
const GUEST_FIELDS: readonly string[] = []

/** Stores that still import another store, relative to `functions/`. Same rule: only shrinks, then goes. */
const PENDING_STORE_COUPLING: readonly string[] = []

/** Operations no smoke suite calls yet, each with the case that will add it. Empty: every operation has a suite. */
const PENDING_SMOKE: readonly string[] = []

/** A file named for its role in a Lambda folder. Files under `actions/` and one-function files need no name here. */
const ROLE_FILE =
  /^(handler|resource|env|document-client|transact|cognito-store)\.ts$|-(store|access|policy|change)\.ts$/

/** Lambda files with several functions and no role name. Each one is split or renamed, then removed from here. */
const ROLE_EXCEPTIONS: readonly string[] = [
  'custom-message/invitation-email.ts',
  'pre-sign-up/link-outcome-metric.ts',
]

const OPERATION_FIELD = /^ {2}(\w+): a\s*$/gm
const STORE_IMPORT = /from '[^']*-store'/
const SIBLING_IMPORT = /from '\.\/[^']+'/

function toKebabCase(name: string): string {
  return name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)
}

function listFiles(folder: string, keep: (path: string) => boolean): string[] {
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const path = join(folder, entry.name)
    if (entry.isDirectory()) {
      return entry.name === '__tests__' || entry.name === 'node_modules'
        ? []
        : listFiles(path, keep)
    }
    return keep(path) ? [path] : []
  })
}

/** Every file under a folder, tests included. */
function listEveryFile(folder: string): string[] {
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const path = join(folder, entry.name)
    if (entry.isDirectory()) {
      return entry.name === 'node_modules' ? [] : listEveryFile(path)
    }
    return [path]
  })
}

/** Each operation in `data/operations/*.ts` with the text of its declaration. */
function readOperations(): { name: string; source: string }[] {
  const folder = join(AMPLIFY, 'data', 'operations')
  return readdirSync(folder).flatMap((file) => {
    const text = readFileSync(join(folder, file), 'utf8')
    const starts = [...text.matchAll(OPERATION_FIELD)]
    return starts.map((match, index) => ({
      name: match[1],
      source: text.slice(match.index, starts[index + 1]?.index ?? text.length),
    }))
  })
}

/** The text of every smoke suite in `scripts/smoke/suites`. */
function readSmokeSuites(): string[] {
  const folder = join(AMPLIFY, '..', 'scripts', 'smoke', 'suites')
  return readdirSync(folder).map((file) => readFileSync(join(folder, file), 'utf8'))
}

function readServedHandlers(): { path: string; source: string }[] {
  return listFiles(FUNCTIONS, (path) => path.endsWith('/handler.ts'))
    .map((path) => ({ path, source: readFileSync(path, 'utf8') }))
    .filter(({ source }) => source.includes('serveRoute('))
}

/** A file has a role when it is named for one, sits under `actions/`, or is named for its only function. */
function hasLambdaRole(path: string, source: string): boolean {
  if (path.includes('/actions/') || ROLE_FILE.test(basename(path))) {
    return true
  }
  const exports = [...source.matchAll(/^export (?:async )?(const|function) (\w+)/gm)]
  if (exports.length === 0) {
    return false
  }
  if (exports.every((match) => match[1] === 'const')) {
    // a data module
    return true
  }
  return (
    exports.length === 1 &&
    exports[0][1] === 'function' &&
    toKebabCase(exports[0][2]) === basename(path, '.ts')
  )
}

describe('architecture', () => {
  it('gives every operation Lambda its folder, resource and config module', () => {
    const missing = LAMBDA_DATA_SOURCES.map(toKebabCase).filter(
      (name) =>
        !existsSync(join(FUNCTIONS, name, 'handler.ts')) ||
        !existsSync(join(FUNCTIONS, name, 'resource.ts')) ||
        !existsSync(join(AMPLIFY, 'config', `${name}-config.ts`)),
    )
    expect(missing).toEqual([])
  })

  it('gives the stores of a Lambda one document client', () => {
    const storesByFolder = new Map<string, string[]>()
    for (const store of listFiles(FUNCTIONS, (path) => path.endsWith('-store.ts'))) {
      const folder = dirname(store)
      storesByFolder.set(folder, [...(storesByFolder.get(folder) ?? []), store])
    }
    const problems = [...storesByFolder].flatMap(([folder, stores]) => {
      const hasClient = existsSync(join(folder, 'document-client.ts'))
      if (!hasClient && stores.length >= 2) {
        return [`${relative(FUNCTIONS, folder)}: two or more stores and no document-client.ts`]
      }
      return hasClient
        ? stores
            .filter((store) => readFileSync(store, 'utf8').includes('new DynamoDBClient('))
            .map((store) => `${relative(FUNCTIONS, store)}: builds its own DynamoDBClient`)
        : []
    })
    expect(problems).toEqual([])
  })

  it('keeps every store free of other stores, so a table can move out', () => {
    const coupled = listFiles(FUNCTIONS, (path) => path.endsWith('-store.ts'))
      .filter((path) => STORE_IMPORT.test(readFileSync(path, 'utf8')))
      .map((path) => relative(FUNCTIONS, path))
    expect(coupled.filter((path) => !PENDING_STORE_COUPLING.includes(path))).toEqual([])
    expect(PENDING_STORE_COUPLING.filter((path) => !coupled.includes(path))).toEqual([])
  })

  it('keeps a.handler.function to the short guest allowlist', () => {
    const operations = readOperations()
    const onFunction = operations
      .filter(({ source }) => source.includes('a.handler.function('))
      .map(({ name }) => name)
    expect(operations.length).toBeGreaterThan(0)
    expect(onFunction).toEqual(GUEST_FIELDS)
  })

  it('puts a guest-reachable field on a.handler.function and nothing else there', () => {
    const guestOperations = readOperations().filter(({ source }) =>
      source.includes('allow.guest()'),
    )
    expect(guestOperations.map(({ name }) => name).sort()).toEqual([...GUEST_FIELDS].sort())
  })

  it('never lets an action import another action', () => {
    const coupled = listFiles(FUNCTIONS, (path) => /\/actions\/[^/]+\.ts$/.test(path)).filter(
      (path) => SIBLING_IMPORT.test(readFileSync(path, 'utf8')),
    )
    expect(coupled).toEqual([])
  })

  it('keeps handler.ts to a route table and the serveRoute call', () => {
    const handlers = readServedHandlers()
    const withLogic = handlers
      .filter(({ source }) =>
        /\bawait\b|\basync\b|@aws-sdk\/|\bfunction\b|\bnew \w+\(/.test(
          source.replace(/^\s*(\/\/|\*|\/\*).*$/gm, ''),
        ),
      )
      .map(({ path }) => path)
    expect(handlers.length).toBeGreaterThan(0)
    expect(withLogic).toEqual([])
  })

  it('gives every Lambda file one role', () => {
    const files = readdirSync(FUNCTIONS, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && entry.name !== 'shared')
      .flatMap((entry) =>
        listFiles(
          join(FUNCTIONS, entry.name),
          (path) => path.endsWith('.ts') && !path.endsWith('.test.ts'),
        ),
      )
    const unnamed = files
      .filter((path) => !hasLambdaRole(path, readFileSync(path, 'utf8')))
      .map((path) => relative(FUNCTIONS, path))
    expect(unnamed.filter((path) => !ROLE_EXCEPTIONS.includes(path))).toEqual([])
    expect(ROLE_EXCEPTIONS.filter((path) => !unnamed.includes(path))).toEqual([])
    expect(ROLE_EXCEPTIONS.length).toBeLessThanOrEqual(5)
  })

  it('calls every operation from a smoke suite', () => {
    const suites = readSmokeSuites()
    const operations = readOperations().map((operation) => operation.name)
    const uncalled = operations.filter(
      (operation) =>
        !PENDING_SMOKE.includes(operation) &&
        !suites.some((source) => new RegExp(`\\b${operation}\\b`).test(source)),
    )
    expect(uncalled).toEqual([])
  })

  it('names the product only in project-config.ts, so a fork renames it in one file', () => {
    const productName = projectConfig.displayName.toLowerCase()
    const naming = [...listEveryFile(AMPLIFY), ...listEveryFile(SCRIPTS)].filter(
      (path) =>
        path !== PROJECT_CONFIG && readFileSync(path, 'utf8').toLowerCase().includes(productName),
    )
    expect(naming.map((path) => relative(AMPLIFY, path))).toEqual([])
  })
})
