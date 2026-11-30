import type { Actors } from './actors.mts'
import type { Gql } from './client.mts'
import type { Ledger } from './ledger.mts'
import type { Target } from './target.mts'

export interface SuiteContext {
  /** A temporary signed-in person, deleted with their rows at cleanup. Make as many as the suite needs. */
  createHuman: Actors['createHuman']
  gql: Gql
  ledger: Ledger
  target: Target
}

export interface Suite {
  /** Must equal the file name: `pnpm smoke <name>` runs `suites/<name>.mts`. */
  name: string
  run: (context: SuiteContext) => Promise<void>
}

export function defineSuite(suite: Suite): Suite {
  return suite
}
