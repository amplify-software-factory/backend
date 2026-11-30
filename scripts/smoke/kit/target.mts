import { readFile } from 'node:fs/promises'
import { createInterface } from 'node:readline/promises'
import { z } from 'zod'
import { smokeConfig } from '../smoke.config.mts'

export type TargetName = 'main' | 'prod' | 'sandbox'

const outputsSchema = z.object({
  auth: z.object({
    aws_region: z.string(),
    identity_pool_id: z.string(),
    user_pool_client_id: z.string(),
    user_pool_id: z.string(),
  }),
  data: z.object({ url: z.string().url() }),
  storage: z.object({ aws_region: z.string(), bucket_name: z.string() }),
})

export type Outputs = z.infer<typeof outputsSchema>

export interface Target {
  name: TargetName
  outputs: Outputs
}

const WORKSPACE = new URL('../../../../', import.meta.url)

async function readOutputs(name: TargetName): Promise<Outputs | null> {
  const text = await readFile(new URL(smokeConfig.outputs[name], WORKSPACE), 'utf8').catch(
    () => null,
  )
  return text === null ? null : outputsSchema.parse(JSON.parse(text))
}

function sameStack(one: Outputs, other: Outputs | null): boolean {
  return (
    other !== null &&
    (one.data.url === other.data.url || one.auth.user_pool_id === other.auth.user_pool_id)
  )
}

/** Why a target must not run, or null. A prod that was never deployed has no outputs to confuse with. */
export function refusalFor(
  name: TargetName,
  outputs: Outputs,
  others: { main: Outputs | null; prod: Outputs | null },
): string | null {
  if (name === 'main' && sameStack(outputs, others.prod)) {
    return 'main cannot be told apart from prod'
  }
  if (name === 'sandbox' && (sameStack(outputs, others.main) || sameStack(outputs, others.prod))) {
    return 'the sandbox outputs point at main or prod'
  }
  return null
}

async function confirmProd(): Promise<boolean> {
  if (!process.stdin.isTTY) {
    return true
  }
  const prompt = createInterface({ input: process.stdin, output: process.stdout })
  const answer = await prompt.question('⚠  This writes to PROD. Type "prod" to continue: ')
  prompt.close()
  return answer.trim() === 'prod'
}

function refuse(reason: string): never {
  console.error(`❌ refusing to run: ${reason}`)
  process.exit(2)
}

/** Fails closed: a target that cannot be told apart from another environment is refused. */
export async function resolveTarget(name: TargetName, confirmedProd: boolean): Promise<Target> {
  const [main, prod, sandbox] = await Promise.all([
    readOutputs('main'),
    readOutputs('prod'),
    readOutputs('sandbox'),
  ])
  const outputs = { main, prod, sandbox }[name]
  if (!outputs) {
    return refuse(`no outputs for ${name} at ${smokeConfig.outputs[name]}`)
  }
  const refusal = refusalFor(name, outputs, { main, prod })
  if (refusal) {
    return refuse(refusal)
  }
  if (name === 'prod' && !(confirmedProd && (await confirmProd()))) {
    return refuse('prod needs --confirm-prod, given only after the user has said yes')
  }
  return { name, outputs }
}
