import type { TargetName } from './target.mts'

export interface Options {
  confirmProd: boolean
  keep: boolean
  list: boolean
  names: string[]
  target: TargetName
}

const TARGETS: readonly string[] = ['main', 'prod', 'sandbox']

export function readOptions(argv: string[]): Options {
  const options: Options = {
    confirmProd: false,
    keep: false,
    list: false,
    names: [],
    target: 'main',
  }
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (arg === '--confirm-prod') {
      options.confirmProd = true
    } else if (arg === '--keep') {
      options.keep = true
    } else if (arg === '--list') {
      options.list = true
    } else if (arg === '--target') {
      index += 1
      const target = argv[index]
      if (!TARGETS.includes(target)) {
        throw new Error(`--target is main, sandbox or prod, not ${target}`)
      }
      options.target = target as TargetName
    } else if (arg.startsWith('--')) {
      throw new Error(`unknown option ${arg}`)
    } else {
      options.names.push(arg)
    }
  }
  return options
}
