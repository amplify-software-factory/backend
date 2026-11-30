# Contributing to the backend

Read the [README](README.md) first and get `pnpm check` green on a clean clone.

## Before you code

- The standards: `.kiro/steering/coding-standards/`, backend first, then universal. Layer files load when you edit a
  matching folder.
- The domain: the product spec shard that owns the feature (`.kiro/steering/product-specs/`, index in
  `.kiro/steering/product.md`). Anything not in a shard is not decided: ask.
- Schema, auth, authorization, data, infrastructure and secrets changes run the four-pass flow
  (`.kiro/steering/four-pass-flow.md`): plan, implement, refactor and review, bug hunt, smoke.

## Access

- AWS: each teammate has one IAM Identity Center user in the project's AWS account, granted by the repo owner. Each
  developer deploys their own sandbox (`pnpm sandbox`).
- Amplify console and branch secrets: the repo owner only. Ask the repo owner for a change.

## Workflow

1. Branch off `main`: `feat/`, `fix/`, `refactor/`, `docs/` or `chore/`, then a short kebab-case name.
2. Commit with one plain sentence that says what changed and why. No type prefix.
3. Open a pull request into `main`. `check.yml` runs the no-AWS gates on it, and `main` deploys after merge.
4. Never push to `prod`. Production changes go through `pnpm release`.
5. Wait for the checks to pass before you merge. One approval is required, given by the repo owner. There is no
   CODEOWNERS file yet.
6. `main` and `prod` are protected: no force push, no deletion, no merge without the pull request and the passing
   `check` workflow.

## Local checks

- On commit, lefthook runs Biome (it fixes what it safely can and re-stages) and betterleaks on the staged files.
- On push, lefthook runs typecheck, lint, knip, the tests, `schema:check` and `synth:check`. Both need no AWS account.
- Never use `--no-verify`. If a hook blocks you, fix what it reports.
- Common blocks:
  - Biome wants sorted keys: `pnpm exec biome check --write --unsafe <files>`.
  - betterleaks flags a value: remove the value. Adding an entry to `.betterleaksignore` or `.betterleaks.toml` needs
    a maintainer's approval.
  - `schema:check` or `synth:check` fails after a schema edit: the message names the model or the relationship.
  - A new file under `amplify/data/` is missing from `scripts/lib/generate-schema-types.sh`. The client types are
    built from that list.

## Where code goes

Each Lambda folder has one role per file. The roles and the naming rules are in
`.kiro/steering/coding-standards/backend-coding-standards/`.

- `handler.ts` routes the request; an action (`actions/<verb-subject>.ts`) does one unit of work.
- A store (`<table>-store.ts`) is the only file that names its table.
- A function used by one Lambda lives in that folder; a function used by two or more lives in `amplify/functions/shared`.

## Recipes

- New operation: an entry in `amplify/data/operations/`, the `invokeLambda` call, a route in the Lambda, an action, a
  store call, an error code in `amplify/functions/shared/api-error-catalog.ts`, and a smoke case (backend §13.5).
- New environment variable: `env.ts` of the Lambda, the `config/*-config.ts` that sets it, and the `testEnv` of its
  tests in the same commit.
- New model: backend §3, and the approval list in backend §12.
- New error code: `amplify/functions/shared/api-error-catalog.ts` with a category and a hint. The client shows the hint,
  so write it for the person who sees it.

## Breaking changes

A change that clients must act on (a renamed field, a removed enum value, a changed error code) is a breaking change
(backend §9.5). Name it in the pull request and in the commit body. Persisted names are not renamed without a plan.

## Releases

`pnpm release` and `pnpm release:tag` cut a release. CHANGELOG.md gets an entry only at release, never in an ordinary
change.

## Agents

Agents follow the same rules. The `.kiro` steering files load them.
