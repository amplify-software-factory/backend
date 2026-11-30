#!/bin/bash
# lib/generate-schema-types.sh
#
# Shared library, not runnable on its own. Sourced by publish-platform-config.sh (CI: generate, validate, push)
# and schema-check.sh (local and CI gate: generate, validate, no push). Both must run the same transform, so it
# lives here once.
#
# Exposes:
#   generate_schema_types <src_data_dir> <out_dir>          copies the client-safe files, writes client-schema.ts
#   validate_generated_resource <generated_resource_path>   pattern checks, import allowlist, TypeScript parse
#
# Why a transform exists: no `ampx` command produces the type a client needs. `generateClient<Schema>()` wants
# `ClientSchema<typeof schema>`, which lives in resource.ts. That file also imports Lambda resources and calls
# defineData(), and neither survives in a client bundle. So resource.ts is rewritten.
#
# WARNING: `@aws-amplify/backend` is not installed in a client and never will be (it pulls in all of CDK). Every
# file imports `a` from it, so a verbatim copy makes `a` resolve to `any`. That cascades into `Schema` degrading to
# an index signature: clients see models as possibly undefined and derived types as `any`. It compiles, so nothing
# warns. Every import specifier is therefore rewritten to `@aws-amplify/data-schema`, which re-exports the same two
# symbols verbatim and is already a transitive dependency of `aws-amplify`.
#
# `a.handler` is the one part of `a` this loses. The transform strips every `.handler()` call, so nothing in the
# bundle reaches for it.
#
# WARNING: the transform handles today's schema shape; the validator makes tomorrow's fail loudly. A construct it does
# not know (a conversation handler, a schema-level `allow.resource()` grant) is not stripped, and the allowlist
# rejects the result. That is the intended failure: a broken resource.ts in platform-config breaks every client at once.
#
# No `set -e`: sourced into callers that set it themselves. Failure is signalled by return code.

# Every import the generated resource.ts may carry. An allowlist, not a count: a count passes while the wrong module
# leaks through. Add an entry only when a new frontend-safe module is spread into the schema. The backend package is
# not listed: the rewrite removes it, and it is forbidden outright.
SAFE_IMPORT_SPECIFIERS="@aws-amplify/data-schema|\./custom-types|\./enum-values|\./enums|\./models/[a-z-]+|\./operations/[a-z-]+"

# The package every generated file must import `a` from, and the one it must not.
BACKEND_ONLY_PACKAGE="@aws-amplify/backend"
CLIENT_SAFE_PACKAGE="@aws-amplify/data-schema"

# Copy one file, pointing its `a` import at a package a client can resolve.
# Anchored on `from '…'` so prose that names the package stays untouched.
_rewrite_import_specifier() {
  sed "s|from '$BACKEND_ONLY_PACKAGE'|from '$CLIENT_SAFE_PACKAGE'|" "$1" > "$2"
}

# Copy one operations file, removing its Lambda wiring: the import of the function resource, and every
# `.handler(...)` call that names it. ClientSchema derives an operation's type from `.arguments()` and `.returns()`,
# so a handler adds nothing to the client type, and it references an identifier the first edit deleted.
#
# The whole `.handler` line is taken. That is safe only because `.authorization()` follows `.handler()` and carries
# the trailing comma. Where `.handler()` came last, the comma would go with it and two properties would run together.
# Every pattern check accepts that and TypeScript does not. The parse check in validate_generated_resource is the backstop.
_strip_lambda_wiring() {
  sed \
    -e '/from.*functions\//d' \
    -e '/from .\.\.\/invoke-lambda./d' \
    -e "s|from '$BACKEND_ONLY_PACKAGE'|from '$CLIENT_SAFE_PACKAGE'|" \
    "$1" \
    | perl -0777 -pe 's/\n[ \t]*\.handler\(a\.handler\.function\([^)]*\)\)//g; s/\n[ \t]*\.handler\(invokeLambda\([^)]*\)\)//g;' \
    > "$2"
}

# generate_schema_types <src_data_dir> <out_dir>
#
# src_data_dir  amplify/data, relative or absolute
# out_dir       where the schema-types/ bundle is written
generate_schema_types() {
  local src_dir="$1"
  local out_dir="$2"

  mkdir -p "$out_dir"

  # These contain nothing but `a` and plain data, so the import specifier is their only edit.
  local file
  for file in enum-values enums custom-types staff-audiences; do
    if [ ! -f "$src_dir/$file.ts" ]; then
      echo "❌ $src_dir/$file.ts missing — aborting."
      return 1
    fi
    _rewrite_import_specifier "$src_dir/$file.ts" "$out_dir/$file.ts"
    echo "   ✅ Copied $file.ts"
  done
  # A feature's own enum values, enums and custom types, spread into the files above. A glob, so a new feature needs
  # no edit here.
  local feature_file
  for feature_file in "$src_dir/"*-enum-values.ts "$src_dir/"*-enums.ts "$src_dir/"*-custom-types.ts; do
    [ -f "$feature_file" ] || continue
    _rewrite_import_specifier "$feature_file" "$out_dir/$(basename "$feature_file")"
    echo "   ✅ Copied $(basename "$feature_file")"
  done

  # models/*.ts: one file per domain, spread into the schema. Only `a` needs changing. A glob, so a new domain
  # needs no edit here.
  if [ -d "$src_dir/models" ]; then
    mkdir -p "$out_dir/models"
    local model_file
    for model_file in "$src_dir/models/"*.ts; do
      _rewrite_import_specifier "$model_file" "$out_dir/models/$(basename "$model_file")"
    done
    echo "   ✅ Copied models/ ($(find "$src_dir/models" -maxdepth 1 -name '*.ts' | wc -l | tr -d ' ') files)"
  else
    echo "❌ $src_dir/models missing — aborting."
    return 1
  fi

  # operations/*.ts: custom queries and mutations. They belong in the bundle, because ClientSchema derives each
  # operation's argument and return types from them. Without them clients see no custom mutations. They lose the
  # Lambda wiring.
  if [ -d "$src_dir/operations" ]; then
    mkdir -p "$out_dir/operations"
    local operations_file
    for operations_file in "$src_dir/operations/"*.ts; do
      _strip_lambda_wiring "$operations_file" "$out_dir/operations/$(basename "$operations_file")"
    done
    echo "   ✅ Copied operations/ ($(find "$src_dir/operations" -maxdepth 1 -name '*.ts' | wc -l | tr -d ' ') files, Lambda wiring stripped)"
  else
    echo "❌ $src_dir/operations missing — aborting."
    return 1
  fi

  if [ ! -f "$src_dir/resource.ts" ]; then
    echo "❌ $src_dir/resource.ts missing — aborting."
    return 1
  fi

  echo "   📝 Generating resource.ts (frontend-safe, Schema type only)..."

  local generated="$out_dir/resource.ts"

  # Four edits, in order:
  # 1. sed drops `, defineData` from the import list. Removing it leaves a valid import.
  # 2. sed repoints `a` / `ClientSchema` at the client package. It runs after step 1, because defineData does not
  #    exist in that package.
  # 3. sed drops imports of backend-only neighbours (functions/, config/). They are used only inside the defineData()
  #    block that step 4 removes.
  # 4. awk prints through `export type Schema` and stops, dropping the defineData() block and everything after it.
  # No handler stripping: operations moved to operations/, so this file carries no .handler() call.
  sed \
    -e 's/, defineData//g' \
    -e '/from.*\.\.\/functions\//d' \
    -e '/from.*\.\.\/config\//d' \
    -e "s|from '$BACKEND_ONLY_PACKAGE'|from '$CLIENT_SAFE_PACKAGE'|" \
    "$src_dir/resource.ts" \
    | awk '
        /^export type Schema/ { print; exit }
        { print }
      ' > "$generated"

  echo "   ✅ Generated resource.ts"

  cat > "$out_dir/client-schema.ts" << 'SCHEMA_EOF'
/**
 * AUTO-GENERATED — do not edit.
 *
 * Written by the backend's scripts/ci/publish-platform-config.sh from `amplify/data`. A hand edit here is
 * overwritten on the next deploy, and the client would be typed against something the API is not.
 *
 * Usage:
 *   import type { Schema } from 'schema-types/client-schema'
 *   const client = generateClient<Schema>()
 *
 */
export type { Schema } from './resource'
SCHEMA_EOF

  echo "   ✅ Generated client-schema.ts"

  # The whole bundle, not just resource.ts. validate_generated_resource reads one file, which is how a backend-only
  # import shipped in the others. This runs here because out_dir is known here, without changing either caller's
  # signature.
  local leaked
  leaked=$(grep -rln "from '$BACKEND_ONLY_PACKAGE'\|from '.*functions/\|invoke-lambda\|invokeLambda" "$out_dir" 2>/dev/null || true)
  if [ -n "$leaked" ]; then
    echo "   ❌ A backend-only import survived the rewrite in:"
    echo "$leaked" | sed "s|^$out_dir/|      |"
    echo "      A client cannot resolve it, and the failure is silent — see the header."
    return 1
  fi
  echo "   ✅ No backend-only imports in the bundle"

  # Parse every generated file, not just resource.ts. The transform edits operations/*.ts too, where a dropped comma
  # would run two operations together, satisfy every grep, and be invalid TypeScript. Parse only: no import
  # resolution, no type-checking, so it needs nothing but `typescript` on disk.
  if command -v node >/dev/null 2>&1; then
    local parse_output parse_status=0
    parse_output=$(node -e '
      let ts
      try { ts = require("typescript") } catch { process.exit(3) }
      const fs = require("node:fs")
      const path = require("node:path")
      const root = process.argv[1]
      const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        const full = path.join(dir, entry.name)
        return entry.isDirectory() ? walk(full) : full.endsWith(".ts") ? [full] : []
      })
      let broken = 0
      for (const file of walk(root)) {
        const source = ts.createSourceFile(file, fs.readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
        for (const d of source.parseDiagnostics ?? []) {
          const at = d.file && d.start != null ? d.file.getLineAndCharacterOfPosition(d.start) : { line: 0, character: 0 }
          console.error(`      ${path.relative(root, file)} TS${d.code} (${at.line + 1}:${at.character + 1}): ${ts.flattenDiagnosticMessageText(d.messageText, " ")}`)
          broken += 1
        }
      }
      if (broken) process.exit(1)
    ' "$out_dir" 2>&1) || parse_status=$?

    if [ "$parse_status" -eq 3 ]; then
      echo "   ⚠️  typescript not resolvable — skipped the bundle parse check."
    elif [ "$parse_status" -ne 0 ]; then
      echo "   ❌ A generated file is not valid TypeScript:"
      echo "$parse_output"
      return 1
    else
      echo "   ✅ Every generated file parses"
    fi
  fi

  return 0
}

# validate_generated_resource <generated_resource_path>
#
# Cheap here, expensive later: a broken resource.ts in platform-config breaks every client at once, with no error on
# their side until a build fails.
validate_generated_resource() {
  local generated="$1"
  local failed=0

  _require() {
    if ! grep -q "$2" "$generated"; then
      echo "   ❌ Missing required pattern: $1 ($2)"
      failed=1
    fi
  }

  _forbid() {
    if grep -q "$2" "$generated"; then
      echo "   ❌ Forbidden pattern leaked: $1 ($2)"
      grep -n "$2" "$generated" | head -3 | sed 's/^/      /'
      failed=1
    fi
  }

  _require "the a / ClientSchema import"  "import { a, type ClientSchema }"
  _require "the customTypes import"       "import { customTypes }"
  _require "the enums import"             "import { enums }"
  # Anchored on the part Biome cannot wrap: the declaration start.
  _require "the schema declaration"       "const schema = a"
  _require "the Schema type export"       "export type Schema"

  _forbid "Lambda resource import"        "from.*functions/"
  _forbid "the backend-only package"      "from '$BACKEND_ONLY_PACKAGE'"
  _forbid "defineData"                    "defineData"
  _forbid "a Lambda handler call"         "\.handler(a\.handler\.function("
  _forbid "the defineData() export"       "export const data"
  # Not in our schema today. Checked anyway: if one is added, the transform does not strip it, and the identifiers
  # it references are gone.
  _forbid "schema-level allow.resource()" "allow\.resource("

  local unexpected
  unexpected=$(grep "^import" "$generated" | grep -vE "from '($SAFE_IMPORT_SPECIFIERS)'" || true)
  if [ -n "$unexpected" ]; then
    echo "   ❌ Import not on the frontend-safe allowlist:"
    echo "$unexpected" | sed 's/^/      /'
    failed=1
  fi

  # Proves the awk cut landed where it should.
  local last_line
  last_line=$(grep -v '^$' "$generated" | tail -1)
  if ! echo "$last_line" | grep -q "export type Schema"; then
    echo "   ❌ Last line is not the Schema export. Got: $last_line"
    failed=1
  fi

  # Syntax parse. The pattern checks above see WHAT is in the file, not whether it PARSES: a dropped comma satisfies
  # every pattern and is still invalid TypeScript. Parse only, and best-effort so this library works in a bare shell.
  # publish-platform-config.sh hard-requires the toolchain, since it is the path that reaches every client.
  if command -v node >/dev/null 2>&1; then
    local syntax_output syntax_status=0
    syntax_output=$(node -e '
      let ts
      try { ts = require("typescript") } catch { process.exit(3) }
      const fs = require("node:fs")
      const file = process.argv[1]
      const source = ts.createSourceFile(file, fs.readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
      const diagnostics = source.parseDiagnostics ?? []
      for (const d of diagnostics) {
        const at = d.file && d.start != null ? d.file.getLineAndCharacterOfPosition(d.start) : { line: 0, character: 0 }
        console.error(`      TS${d.code} (${at.line + 1}:${at.character + 1}): ${ts.flattenDiagnosticMessageText(d.messageText, " ")}`)
      }
      if (diagnostics.length) process.exit(1)
    ' "$generated" 2>&1) || syntax_status=$?

    if [ "$syntax_status" -eq 3 ]; then
      echo "   ⚠️  typescript not resolvable — skipped the parse check (pattern checks ran)."
    elif [ "$syntax_status" -ne 0 ]; then
      echo "   ❌ Generated resource.ts is not valid TypeScript:"
      echo "$syntax_output"
      failed=1
    fi
  else
    echo "   ⚠️  node not found — skipped the parse check (pattern checks ran)."
  fi

  return $failed
}
