/**
 * Read and write guards for the identity and organization models.
 *
 * The product is B2B with no public surface. A `guest` or `authenticated` rule on `User` would let any caller list every
 * user. A missing `disableOperations` would let a signed-in user write rows directly, skipping the Lambda that
 * validates the write and checks who may act. An owner rule on an organization model would open a second read path
 * beside the Lambda reads.
 *
 * A deleted rule is invisible to the compiler and to every other test, so this reads the model source and fails the
 * build instead.
 *
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

/** Subjects that open a model to anyone signed in, or to anyone at all. */
const OPEN_SUBJECTS = ['guest(', 'authenticated(']

/** The three write verbs, disabled on every model that only a Lambda may write. */
const LAMBDA_ONLY_WRITES = ".disableOperations(['create', 'update', 'delete'])"

/** The organization models also drop the generated list: a table scan, and the name a Lambda read uses. */
const LAMBDA_ONLY_WRITES_AND_LISTS = ".disableOperations(['create', 'update', 'delete', 'list'])"

/** The staff-only read rule the organization models use. */
const STAFF_READ = "allow.groups(STAFF_READERS).to(['read'])"

/** Each model's source file, read once. */
function readModelsFile(file: string): string {
  return readFileSync(join(__dirname, '..', 'models', file), 'utf8')
}

/**
 * One model's source, from its key to the next model's key, or to the end of the file.
 *
 * Model keys sit at two spaces of indentation and end in `: a`. Field lines sit deeper, so they never match.
 */
function readModelBlock(source: string, model: string): string {
  const header = `\n  ${model}: a\n`
  const start = source.indexOf(header)
  // Sanity check: a renamed model would otherwise make every assertion below pass without checking anything.
  if (start < 0) {
    throw new Error(`could not find the ${model} model`)
  }
  const nextKey = /\n {2}[A-Za-z]+: a\n/g
  nextKey.lastIndex = start + header.length
  const next = nextKey.exec(source)
  return source.slice(start, next ? next.index : source.length)
}

const identitySource = readModelsFile('identity-models.ts')
const organizationSource = readModelsFile('organization-models.ts')

describe('User read rules', () => {
  const user = readModelBlock(identitySource, 'User')

  it('is a real model block, not an empty slice', () => {
    expect(user.length).toBeGreaterThan(1_000)
  })

  it('has no guest or authenticated rule, on the model or on any field', () => {
    for (const subject of OPEN_SUBJECTS) {
      expect(user).not.toContain(subject)
    }
  })

  it('lets the owner read only, so every write goes through a validating Lambda', () => {
    expect(user).toContain("allow.ownerDefinedIn('id').identityClaim('sub').to(['read'])")
    expect(user).not.toContain("to(['read', 'update'])")
  })

  it('disables create, update and delete', () => {
    expect(user).toContain(LAMBDA_ONLY_WRITES)
  })
})

describe('organization model read and write rules', () => {
  const models = [
    ['Organization', organizationSource],
    ['OrganizationRole', organizationSource],
    ['OrganizationMembership', organizationSource],
  ] as const

  for (const [model, source] of models) {
    describe(model, () => {
      const block = readModelBlock(source, model)

      it('is a real model block, not an empty slice', () => {
        expect(block.length).toBeGreaterThan(300)
      })

      it('disables create, update, delete and list, so only a Lambda writes or lists it', () => {
        expect(block).toContain(LAMBDA_ONLY_WRITES_AND_LISTS)
      })

      it('has no guest or authenticated rule', () => {
        for (const subject of OPEN_SUBJECTS) {
          expect(block).not.toContain(subject)
        }
      })

      // Members read these through Lambda reads; an owner rule would be a second read path beside them.
      it('grants read to staff through the shared audience, and to nobody else', () => {
        expect(block).toContain(STAFF_READ)
        expect(block).not.toContain('ownerDefinedIn')
      })

      it('generates no GraphQL query for its indexes, which only Lambdas read', () => {
        const indexCount = block.match(/index\(/g)?.length ?? 0
        const suppressedCount = block.match(/\.queryField\(null\)/g)?.length ?? 0
        expect(suppressedCount).toBe(indexCount)
      })
    })
  }
})
