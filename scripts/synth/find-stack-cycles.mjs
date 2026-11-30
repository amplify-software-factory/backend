#!/usr/bin/env node
// =============================================================================
// find-stack-cycles.mjs
//
// Finds the circular dependencies a CloudFormation deploy refuses, in a
// synthesised assembly — both shapes:
//
//   between nested stacks   `ampx` reports CloudformationStackCircularDependencyError
//   inside one template     the stack fails CREATE/UPDATE with "Circular dependency
//                           between resources: [...]"
//
// Local gates cannot see these: a cycle appears when the deployer orders resources, not when constructs are built.
//
// How it works: CloudFormation orders the resources of one template by the
// references between them — `Ref`, `Fn::GetAtt`, `Fn::Sub` `${...}` and
// `DependsOn`. A nested stack is just another resource of its parent template, so
// one graph per template covers both shapes: a parent always precedes its
// children, so a cycle never crosses templates. Reports the logical ids
// CloudFormation prints, so a local failure reads like the remote one.
//
// Node rather than shell, because it parses templates. No AWS account, no network.
//
// Usage:  node scripts/synth/find-stack-cycles.mjs <assembly-dir>
//   0      no cycle — the deployer can order every resource
//   non-0  a cycle, naming the resources that form it
// =============================================================================
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const NESTED_STACK_TYPE = 'AWS::CloudFormation::Stack'

/** `${Name}` or `${Name.Attribute}` inside an `Fn::Sub` string; `${!Literal}` is an escape, not a reference. */
const SUB_REFERENCE_PATTERN = /\$\{([^!}][^}.]*)(?:\.[^}]*)?\}/g

/** The logical ids an `Fn::Sub` string names, minus the variables its own map defines. */
function readSubTargets(value) {
  const [text, variables] = Array.isArray(value) ? value : [value, {}]
  if (typeof text !== 'string') {
    return []
  }
  const local = new Set(Object.keys(variables ?? {}))

  return [...text.matchAll(SUB_REFERENCE_PATTERN)]
    .map((match) => match[1])
    .filter((name) => !local.has(name))
}

/**
 * Every logical id `node` references, anywhere in its shape.
 *
 * Recursive over a parsed template rather than a regex over its text, so a logical id that appears inside a
 * plain string — a comment, an inline policy, a bundled function — is never mistaken for an edge. Depth is
 * bounded by the template's own nesting.
 */
function collectReferenceTargets(node, targets) {
  if (Array.isArray(node)) {
    for (const item of node) {
      collectReferenceTargets(item, targets)
    }
    return
  }
  if (node === null || typeof node !== 'object') {
    return
  }

  for (const [key, value] of Object.entries(node)) {
    if (key === 'Ref' && typeof value === 'string') {
      targets.add(value)
      continue
    }
    if (key === 'Fn::GetAtt' && Array.isArray(value) && typeof value[0] === 'string') {
      targets.add(value[0])
      continue
    }
    if (key === 'Fn::GetAtt' && typeof value === 'string') {
      targets.add(value.split('.')[0])
      continue
    }
    if (key === 'Fn::Sub') {
      for (const target of readSubTargets(value)) {
        targets.add(target)
      }
    }
    collectReferenceTargets(value, targets)
  }
}

/**
 * Which resources each resource in `template` depends on.
 *
 * Only edges onto another resource of the same template count: a `Ref` to a template parameter or a pseudo
 * parameter (`AWS::Region`) orders nothing.
 */
function buildResourceGraph(template) {
  const resources = template.Resources ?? {}
  const resourceIds = new Set(Object.keys(resources))
  const graph = new Map()

  for (const [id, resource] of Object.entries(resources)) {
    const targets = new Set()

    collectReferenceTargets(resource?.Properties ?? {}, targets)
    const dependsOn = resource?.DependsOn ?? []
    for (const target of Array.isArray(dependsOn) ? dependsOn : [dependsOn]) {
      targets.add(target)
    }

    graph.set(
      id,
      new Set([...targets].filter((target) => target !== id && resourceIds.has(target))),
    )
  }

  return graph
}

/**
 * The first cycle in `graph` as the list of nodes forming it, or null when there is none.
 *
 * Depth-first over an explicit path, so what comes back is the loop itself rather than the fact that one
 * exists — a reader needs the members to know which reference to break. `visited` bounds it: no node is
 * entered twice.
 */
function findCycle(graph) {
  const visited = new Set()
  const path = []

  function walk(node) {
    const enteredAt = path.indexOf(node)
    if (enteredAt !== -1) {
      return [...path.slice(enteredAt), node]
    }
    if (visited.has(node)) {
      return null
    }

    visited.add(node)
    path.push(node)
    for (const next of graph.get(node) ?? []) {
      const cycle = walk(next)
      if (cycle) {
        return cycle
      }
    }
    path.pop()

    return null
  }

  for (const node of graph.keys()) {
    const cycle = walk(node)
    if (cycle) {
      return cycle
    }
  }

  return null
}

/** Explain a cycle in the terms of the shape it is — the fix differs (see the runbook). */
function reportCycle(cycle, template, file) {
  const betweenStacks = cycle.every((id) => template.Resources[id]?.Type === NESTED_STACK_TYPE)

  console.error(
    betweenStacks
      ? '❌ Circular dependency between nested stacks. The deployer cannot order these:'
      : '❌ Circular dependency between resources in one template. CloudFormation cannot order these:',
  )
  console.error()
  console.error(`   ${cycle.join('\n   → ')}`)
  console.error()
  console.error(`   in ${file}`)
  console.error()
  console.error('A reference runs both ways somewhere in that loop — usually an IAM grant or an')
  console.error(
    'environment variable naming a resource that, through its own stack, depends back on',
  )
  console.error('the function. Remove the edge (a standalone Policy, a name not derived from the')
  console.error('construct) or co-locate the construct with the resource that names it.')
}

const assemblyDir = process.argv[2]
if (!assemblyDir) {
  console.error('❌ Usage: node scripts/synth/find-stack-cycles.mjs <assembly-dir>')
  process.exit(1)
}

const templateFiles = readdirSync(assemblyDir).filter((file) => file.endsWith('.template.json'))
if (templateFiles.length === 0) {
  console.error(`❌ No templates in ${assemblyDir} — synth wrote nothing to check.`)
  process.exit(1)
}

let checkedResources = 0

for (const file of templateFiles) {
  const template = JSON.parse(readFileSync(join(assemblyDir, file), 'utf8'))
  const graph = buildResourceGraph(template)
  checkedResources += graph.size

  const cycle = findCycle(graph)
  if (cycle) {
    reportCycle(cycle, template, file)
    process.exit(1)
  }
}

console.log(
  `✅ Stack cycles — ${checkedResources} resources across ${templateFiles.length} templates, none in a loop.`,
)
