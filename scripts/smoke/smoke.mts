// Usage: pnpm smoke [suite …] [--list] [--keep] [--target main|sandbox|prod [--confirm-prod]]
// Adding a suite is adding suites/<subject>.mts; removing it is deleting the file (see README.md).
import { readdir } from 'node:fs/promises'
import { createActors, sweepStaleHumans } from './kit/actors.mts'
import { check, summary } from './kit/checks.mts'
import { createGql } from './kit/client.mts'
import { createLedger } from './kit/ledger.mts'
import { readOptions } from './kit/options.mts'
import type { Suite } from './kit/suite.mts'
import { resolveTarget } from './kit/target.mts'

const TIMEOUT_MS = Number(process.env.SMOKE_TIMEOUT_MS ?? 15 * 60_000)
const SUITES_DIR = new URL('./suites/', import.meta.url)

async function loadSuites(): Promise<Map<string, Suite>> {
  const files = (await readdir(SUITES_DIR)).filter((file) => file.endsWith('.mts')).sort()
  const suites = new Map<string, Suite>()
  for (const file of files) {
    const suite = ((await import(new URL(file, SUITES_DIR).href)) as { suite: Suite }).suite
    if (suite.name !== file.replace(/\.mts$/, '')) {
      throw new Error(`suites/${file} is named "${suite.name}"; a suite's name is its file name`)
    }
    suites.set(suite.name, suite)
  }
  return suites
}

const options = readOptions(process.argv.slice(2))
const suites = await loadSuites()
if (options.list) {
  console.log([...suites.keys()].join('\n'))
  process.exit(0)
}
const unknown = options.names.filter((name) => !suites.has(name))
if (unknown.length > 0) {
  console.error(`❌ unknown suite ${unknown.join(', ')}; known: ${[...suites.keys()].join(', ')}`)
  process.exit(2)
}

const target = await resolveTarget(options.target, options.confirmProd)
const gql = createGql(target)
const ledger = createLedger(target)
const actors = createActors(target, gql, ledger)

let cleaning: Promise<void> | null = null
const cleanUp = () => {
  cleaning ??= (async () => {
    await actors.settle()
    const { failed, undone } = await ledger.run(options.keep)
    if (!options.keep) {
      console.log(`\n🧹 cleaned up ${undone}${failed.length ? `, ${failed.length} failed` : ''}`)
    }
  })()
  return cleaning
}
const abort = async (reason: string, code: number) => {
  console.error(`\n❌ ${reason}: cleaning up`)
  await cleanUp()
  process.exit(code)
}
process.once('SIGINT', () => void abort('interrupted', 130))
process.once('SIGTERM', () => void abort('terminated', 143))
process.once('uncaughtException', (error) => void abort(`crashed: ${String(error)}`, 1))
process.once('unhandledRejection', (error) => void abort(`crashed: ${String(error)}`, 1))
setTimeout(() => void abort(`timed out after ${TIMEOUT_MS} ms`, 1), TIMEOUT_MS).unref()

console.log(`🎯 ${target.name}: ${target.outputs.data.url}`)
try {
  await sweepStaleHumans(target, ledger)
  for (const name of options.names.length > 0 ? options.names : [...suites.keys()]) {
    console.log(`\n=== ${name} ===`)
    await suites
      .get(name)
      ?.run({ createHuman: actors.createHuman, gql, ledger, target })
      .catch((error: unknown) => check(`${name} ran to the end`, false, String(error)))
  }
} finally {
  await cleanUp()
}

const { failures, passed } = summary()
console.log(`\n${passed} passed, ${failures.length} failed`)
if (failures.length > 0) {
  console.log(failures.map((label) => `  - ${label}`).join('\n'))
  process.exit(1)
}
