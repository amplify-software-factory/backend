# Smoke kit

`pnpm smoke [suite …] [--list] [--keep] [--target main|sandbox|prod --confirm-prod]` runs live checks against a
deployed backend. Default target `main`, read from `platform-config/backend-config/main/`. It needs AWS credentials
in the shell: temporary accounts are made and deleted through the Cognito admin API. A target that cannot be told
apart from prod is refused. Prod stays behind `--confirm-prod`, and no temporary accounts are made there.


## Layout

- `smoke.mts`: the runner. Finds suites by file name.
- `smoke.config.mts`: target names and temporary-account settings.
- `kit/`: the helpers a suite uses (actors, GraphQL client, checks, ledger, token). The client, options and target helpers have tests in `kit/__tests__/`.
- `suites/`: one file per subject: `access`, `account`, `members`, `organization`.

## Add a suite

1. Create `suites/<subject>.mts`, named for its file, exporting `suite = defineSuite({ name: '<subject>', run })`.
   It is found by file name; nothing else is registered.
2. Get people from `createHuman(label)`: signed in, records ensured, deleted at cleanup with the rows the kit tracks.
   `{ ensureRecords: false }` skips the first call. `{ groups: ['admin'] }` makes a staff actor. Call
   `gql(jwt, query, variables)`. `null` for `jwt` sends no credentials.
3. Register the undo of every other write in the `ledger` as you make it: through the API first, else
   `ledger.deleteRows(model, ids)` or `ledger.deleteRowsWhere(model, { key, name }, value)` (a keyed delete or an
   index query, never a scan). Then assert: `check`, `checkError(label, result, code, category)`, and `poll` for an
   index that lags.

## Rules

- Assert `{ category, code }`, never message text. A call AppSync refuses before any Lambda (no or bad token) has no
  envelope: `checkUnauthorized`.
- Suites run A to Z and never depend on another's writes. A suite passes twice in a row.
- Read through primary keys (`getUser`); an index can lag its table.
- Names that are locked carry a per-run random id, so a rerun never meets a leftover claim.
- A run that was killed leaves temporary users behind. The next run deletes any older than 30 minutes, with their rows.
- Organization writes leave `AuditLog` entries behind: they have random ids and no index to reach them. Accepted on
  `main` and sandbox; never smoke them on prod.
- Disable a Cognito user only if the run created it with the temporary-email prefix (an invitee), so cleanup or the
  sweep deletes it.
- Every organization a suite creates goes through `kit/organizations.mts`, which deletes it and its rows at cleanup.
