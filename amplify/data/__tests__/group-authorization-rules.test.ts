/**
 * The guard that keeps a Cognito group out of two `allow.groups` rules on the same model.
 *
 * ─── Why this exists, in one failed build ───
 *
 * A model that declared two model-level group rules sharing a group failed synth. For example:
 *
 * ```
 * allow.groups(['admin', 'moderator', 'support']).to(['read']),
 * allow.groups(['admin', 'moderator']).to(['update', 'delete']),
 * ```
 *
 * That reads as "support may read; admin and moderator may also write", which is what was meant and is **not**
 * what Amplify accepts. Each group in a rule becomes its own `staticGroup` auth directive, so `admin` arrives twice
 * and the GraphQL transformer refuses the whole schema:
 *
 * ```
 * [InvalidDirectiveError] @auth Ticket:userPools:staticGroup:admin:cognito:groups already exists for Ticket
 * ```
 *
 * No local check caught it. `tsc` and Biome accept the builder call, and `schema:check` is a text transform that
 * never builds the data construct. Only the transformer, which runs at deploy, rejects it.
 *
 * The fix is to union the verbs per group: `['support'] → read` plus `['admin', 'moderator'] → read, update, delete`
 * grants the same access and declares each group once.
 *
 * Source parsing is used rather than the built schema. `a.schema(...)` does not expose per-rule authorization in a
 * stable shape, and reaching into its internals would couple this test to a private structure. The source text is
 * what a reviewer reads, which is where an overlap is noticed.
 */

import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const MODELS_DIRECTORY = join(__dirname, '..', 'models')

/**
 * The named audiences a rule may use instead of a literal array, resolved to their members.
 *
 * WARNING: **without this the guard goes blind rather than failing.** A rule reading
 * `allow.groups(STAFF_READERS)` carries no literal for the pattern below to match, so every rule using a
 * constant would simply not be counted and a genuine duplicate would pass. Read from the source of the module
 * that declares them, so a member added there is picked up here rather than drifting.
 *
 */
const NAMED_AUDIENCES = readNamedAudiences()

function readNamedAudiences(): Map<string, string> {
  const source = readFileSync(join(__dirname, '..', 'staff-audiences.ts'), 'utf8')
  const audiences = new Map<string, string>()

  for (const match of source.matchAll(/export const ([A-Z_]+) = \[([^\]]*)\]/g)) {
    audiences.set(match[1] ?? '', match[2] ?? '')
  }

  if (audiences.size === 0) {
    throw new Error('found no named audiences in staff-audiences.ts — this guard would be vacuous')
  }

  return audiences
}

/** A single `allow.groups([…]).to([…])` rule: the groups it names and the verbs it grants them. */
interface GroupRule {
  readonly groups: string[]
  readonly verbs: string[]
}

/**
 * Every `allow.groups(…).to([…])` in one line of source. A line may legally carry more than one.
 *
 * The groups are either a literal array or one of `NAMED_AUDIENCES`; both resolve to the same member list.
 */
function readGroupRules(line: string): GroupRule[] {
  const rules: GroupRule[] = []
  const pattern = /allow\.groups\((\[[^\]]*\]|[A-Z_]+)\)\.to\(\[([^\]]*)\]\)/g

  for (const match of line.matchAll(pattern)) {
    const named = match[1] ?? ''
    const groups = named.startsWith('[')
      ? named.slice(1, -1)
      : (NAMED_AUDIENCES.get(named) ??
        (() => {
          throw new Error(
            `unknown audience ${named} — add it to staff-audiences.ts or use a literal`,
          )
        })())

    rules.push({ groups: splitList(groups), verbs: splitList(match[2] ?? '') })
  }

  return rules
}

/** The group named by more than one rule in the same set, if any. */
function findDuplicatedGroups(rules: GroupRule[]): string[] {
  const counts = new Map<string, number>()

  for (const rule of rules) {
    for (const group of rule.groups) {
      counts.set(group, (counts.get(group) ?? 0) + 1)
    }
  }

  return [...counts.entries()]
    .filter(([, count]) => count > 1)
    .map(([group]) => group)
    .sort()
}

/** `'admin', 'moderator'` → `['admin', 'moderator']`. */
function splitList(raw: string): string[] {
  return raw
    .split(',')
    .map((entry) => entry.trim().replace(/['"]/g, ''))
    .filter((entry) => entry.length > 0)
}

/**
 * Every rule set in a file, keyed by where it starts, where a "set" is one `.authorization(…)` array.
 *
 * The set is the unit that matters, because Amplify turns one array into one list of auth directives — so two
 * rules conflict only when they sit in the same array. Each `.authorization(` opens a set, whether it belongs
 * to a model or to a single field, and a line ending in `[` is what distinguishes a multi-line array from one
 * written inline. Keying by line number rather than by content keeps two identical-looking field rules from
 * being merged into one set and flagged against each other.
 */
function readRuleSets(source: string, fileName: string): Map<string, GroupRule[]> {
  const sets = new Map<string, GroupRule[]>()
  let model = 'unknown'
  let openKey: string | null = null

  source.split('\n').forEach((line, index) => {
    const modelStart = /^ {2}([A-Z][A-Za-z]+): a$/.exec(line)
    if (modelStart?.[1]) {
      model = modelStart[1]
      return
    }

    const trimmed = line.trim()
    if (trimmed.startsWith('*') || trimmed.startsWith('//')) {
      return
    }

    if (trimmed.includes('.authorization(')) {
      const key = `${fileName}:${index + 1} ${model}`
      // Ends with the opening bracket: the rules are on the lines below. Otherwise it is written inline and
      // whatever is on this line is the whole set.
      openKey = trimmed.endsWith('[') ? key : null
      sets.set(key, readGroupRules(line))
      return
    }

    // The array's closing `])`, at the start of its own line — a rule's own `.to([…])` never is.
    if (/^\s*\]\)/.test(line)) {
      openKey = null
      return
    }

    const rules = readGroupRules(line)
    if (rules.length > 0 && openKey) {
      sets.set(openKey, [...(sets.get(openKey) ?? []), ...rules])
    }
  })

  return sets
}

describe('group authorization rules', () => {
  const modelFiles = readdirSync(MODELS_DIRECTORY).filter((name) => name.endsWith('-models.ts'))

  // A floor rather than an exact count: adding a domain should not break this, but a glob that silently
  // matched nothing would make every assertion below pass for the wrong reason.
  it('finds the model files, so the assertions below are not vacuous', () => {
    expect(modelFiles.length).toBeGreaterThanOrEqual(5)
  })

  it('resolves both named audiences, so a rule using one is still counted', () => {
    expect([...NAMED_AUDIENCES.keys()].sort()).toEqual(['MODERATION_STAFF', 'STAFF_READERS'])
  })

  for (const fileName of modelFiles) {
    describe(fileName, () => {
      const source = readFileSync(join(MODELS_DIRECTORY, fileName), 'utf8')
      const ruleSets = readRuleSets(source, fileName)

      it('names each Cognito group in at most one allow.groups rule per authorization block', () => {
        for (const [location, rules] of ruleSets) {
          expect(findDuplicatedGroups(rules), location).toEqual([])
        }
      })
    })
  }
})
