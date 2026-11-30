# Backend

The backend of Amplify Software Factory, a starter workspace for a product built on AWS Amplify Gen 2. It owns auth,
the GraphQL API, the tables, storage, the CDN and every Lambda, and ships what most multi-user products need first:

- sign-in with email, Google and Apple, with sign-up linking;
- users, organizations with members, roles, invitations and ownership transfer;
- onboarding progress, legal acceptance, notifications and their counters, the audit log, idempotent writes;
- device installs, an assets bucket behind a CDN, a Stripe webhook receiver;
- alarms, off by default because they are billed: `amplify/config/alarms-config.ts` says how to turn them on;
- live smoke checks, release scripts and CI.

The sample product is called Sampleco. Its name, identifiers and GitHub organization live in
`amplify/config/project-config.ts`, and its email name and colours in `amplify/auth/email-brand.ts`. No other file
names the product.

## Workspace layout

Each layer is its own repo. Clone them into one parent folder; the paths below are where the code expects them.

```
my-project/
  backend/            this repo
  .kiro/              coding standards, product specs, agent steering (the kiro repo)
  platform-config/    generated amplify_outputs.json and schema types per environment
  web/                the browser client, only needed to try a change end to end
```

`pnpm smoke` against `main` or `prod` reads `platform-config/backend-config/<env>/amplify_outputs.json`; against a
sandbox it reads the `amplify_outputs.json` that `pnpm sandbox` writes in this folder, so the folder must be named
`backend`. Only `backend/` is needed for `pnpm check` and a sandbox. The standards and specs the comments refer to are
in `.kiro/steering/`.

## Prerequisites

- Node: the version in `.nvmrc`, which `engines` also requires.
- pnpm: the version in `packageManager`, through Corepack.
- betterleaks: the version pinned as `BETTERLEAKS_VERSION` in `amplify.yml`, on your `PATH` (`brew install betterleaks`).
- AWS CLI with credentials for your sandbox account (IAM Identity Center works well). The smoke kit uses the shell's
  credentials. The first `pnpm sandbox` in a new account or region stops and links to the Amplify console page that
  bootstraps it; run it again after that.

## Quick start

```
pnpm install                      # also installs the git hooks (lefthook)
pnpm check                        # typecheck, lint, tests, knip, schema and synth checks; no AWS needed
pnpm sandbox                      # your personal sandbox on AWS
pnpm smoke --target sandbox       # live checks against the sandbox
pnpm sandbox:delete               # remove the sandbox when you are done
```

### Secrets

The backend reads eight secrets: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `APPLE_CLIENT_ID`, `APPLE_KEY_ID`,
`APPLE_PRIVATE_KEY`, `APPLE_TEAM_ID`, `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET`. You do not need any of them to
deploy: the first `pnpm sandbox`, and every branch build through `amplify.yml`, writes a placeholder for each one that
is missing and never overwrites an existing one. With placeholders, email sign-in works; Google and Apple sign-in and
the Stripe webhook fail until real values are set.

Replace a placeholder once you have registered the app with the provider:

- Sandbox: `pnpm exec ampx sandbox secret set GOOGLE_CLIENT_ID` (it prompts for the value), then `pnpm sandbox` again.
- Hosted branch (`main`, `prod`): Amplify Console, the app, Hosting → Secrets.

Google and Apple need the redirect URLs of your user pool's domain; Stripe needs the webhook URL of
`receive-stripe-event`. `scripts/secrets/secrets-set-placeholders.sh` explains why placeholders are enough.

## Start a new project from this repo

`npx create-amplify-software-factory <folder>` does steps 1 and 2 for this repo and the other template layers
(web, platform-config, .kiro) at once, and commits the result. The steps below are the same work by hand.

1. Clone it and keep its history, so template updates merge cleanly later:
   `git clone git@github.com:amplify-software-factory/backend.git backend`, then
   `git remote rename origin template`.
2. Change `amplify/config/project-config.ts` (name, identifier, metric namespace, mobile scheme, web origins, GitHub
   organization) and `amplify/auth/email-brand.ts` (colours, one-line pitch). Change `name` and `description` in
   `package.json`: the sandbox stack name comes from `name`.
3. Run `pnpm install` and `pnpm check`. A test fails if the new display name appears in any file but
   `project-config.ts`, and `grep -ri sampleco . --exclude-dir=node_modules` finds any old value you missed.
4. Create your own repo, `git remote add origin <its URL>`, and push `main`.
5. In the Amplify Console, connect the repo and add the `main` and `prod` branches. Each branch is one environment;
   `main` is disposable, only `prod` keeps its tables and buckets.

Your own features go in their own files, spread into the lists in `amplify/data/resource.ts`, `enums.ts`,
`custom-types.ts` and the route table of each handler, so a template update rarely touches the same lines.

## Pull template updates

```
git fetch template
git merge template/main
pnpm install && pnpm check
```

A conflict in `project-config.ts`, `email-brand.ts`, `package.json` or a doc you rewrote (`README.md`) keeps your
values.

## Commands

- `pnpm check`: typecheck, lint, tests, knip, schema and synth checks (`package.json`, `check`).
- `pnpm lint:fix`: Biome, with safe fixes applied.
- `pnpm test`, `pnpm test:watch`: Vitest.
- `pnpm smoke [suite …]`: live checks; see `scripts/smoke/README.md`.
- `pnpm schema:generate <dir>`: write the schema types for a local web checkout. `pnpm schema:generate:app` does the same
  for the app repo.
- `pnpm release`, `pnpm release:tag`: cut a release.

The rest is in `package.json` under `scripts`.

## Layout

- `amplify/backend.ts`: the one place that wires each concern (`setup*` calls).
- `amplify/auth`, `amplify/data`, `amplify/storage`: the Cognito, GraphQL and S3 definitions.
- `amplify/config`: synth-time settings per concern. No Lambda imports these, except the project config.
- `amplify/functions/<lambda>`: one folder per Lambda. `amplify/functions/shared`: helpers used by two or more.
- `scripts/<domain>`: one folder per script group. `scripts/smoke`: the live checks.

## Read next

- [CONTRIBUTING.md](CONTRIBUTING.md): how to change the backend and open a pull request.
- [SECURITY.md](SECURITY.md): how to report a vulnerability and the controls in place.
- [scripts/smoke/README.md](scripts/smoke/README.md): the live checks against a deployed backend.

## License

[MIT](LICENSE)
