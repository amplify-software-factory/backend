#!/bin/bash
# =============================================================================
# schema-check.sh
#
# Two checks on the data schema, cheapest first, both local and offline:
#
#   1. No declared type name collides with a name Amplify's directives reserve.
#   2. The SAME generate + validate the CI publisher runs, into a temp dir, with no
#      push and no network.
#
# Runs before a deploy, not only in CI's postBuild, which runs after the infrastructure has changed. Wired into
# amplify.yml's pre-deploy gates and Lefthook's pre-push.
#
# Usage:  pnpm schema:check
#   0      no reserved-name collision, and the transform still produces a clean
#          frontend-safe bundle
#   non-0  something would fail synth or break the publish to platform-config
# =============================================================================

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"

# shellcheck source=scripts/lib/generate-schema-types.sh
source "$SCRIPT_DIR/../lib/generate-schema-types.sh"

# -----------------------------------------------------------------------------
# assert_no_reserved_type_names
#
# Amplify's directive definitions declare GraphQL enums and inputs of their own —
# `@auth` alone brings `AuthProvider`, `AuthStrategy`, `ModelOperation` and
# `AuthRule` — and the model-introspection generator skips **every** type name those
# definitions declare. So a schema enum, custom type or model sharing one is dropped
# from `enumMap` rather than reported, and synth then fails with `Unknown type
# <Name> found during model introspection schema generation`.
#
# Nothing else catches it: `a.ref()` takes a string, so typecheck is blind, and the
# transform below copies the file verbatim. Before this check the first gate that
# failed was a deploy.
#
# The reserved list is read out of the installed package rather than hardcoded, so an
# Amplify bump that reserves a new name is caught on the next run instead of by a
# -----------------------------------------------------------------------------
assert_no_reserved_type_names() {
  local data_dir="$REPO_ROOT/amplify/data"
  local reserved declared collisions

  # Union across every installed copy of the package. Over-inclusive is the safe
  # direction: a name reserved in any of them is a name not worth using.
  reserved=$(find "$REPO_ROOT/node_modules" -type f \
    -path '*/@aws-amplify/graphql-directives/lib/directives/*.js' \
    -exec grep -hoE '^[[:space:]]+(enum|input)[[:space:]]+[A-Za-z0-9_]+' {} + 2>/dev/null |
    awk '{ print $NF }' | sort -u || true)

  # Fails closed. An empty list would let this gate pass by accident, which is the
  # exact shape of failure it exists to prevent.
  if [ -z "$reserved" ]; then
    echo "   ❌ Could not read Amplify's reserved type names from node_modules."
    echo "      Run 'pnpm install' first. If the package layout moved, fix the path here rather"
    echo "      than deleting the check."
    return 1
  fi

  # Every enum, custom type and model key: a two-space-indented `Name: a…` inside the
  # object its file exports. Matches a model whether or not `.model(` is on that line.
  declared=$(grep -hoE '^  [A-Z][A-Za-z0-9]*: a' \
    "$data_dir/"*enums.ts "$data_dir/"*custom-types.ts "$data_dir/models/"*.ts |
    sed 's/^  //; s/: a$//' | sort -u || true)

  if [ -z "$declared" ]; then
    echo "   ❌ Found no declared type names in $data_dir — the extraction pattern is stale."
    return 1
  fi

  collisions=$(comm -12 <(echo "$declared") <(echo "$reserved") || true)

  if [ -n "$collisions" ]; then
    echo "   ❌ These schema type names are reserved by Amplify's directive definitions:"
    echo "$collisions" | sed 's/^/         /'
    echo "      Each is dropped from the model-introspection schema, so synth fails with"
    echo "      'Unknown type <Name> found during model introspection schema generation'."
    echo "      Rename them."
    return 1
  fi

  echo "   ✅ $(echo "$declared" | wc -l | tr -d ' ') type names checked against $(echo "$reserved" | wc -l | tr -d ' ') reserved names."
  return 0
}

OUTPUT_DIR=$(mktemp -d)
cleanup() {
  rm -rf "$OUTPUT_DIR"
}
trap cleanup EXIT

echo "🔒 Checking type names against Amplify's reserved list..."

if ! assert_no_reserved_type_names; then
  echo "❌ Reserved-name check failed."
  exit 1
fi

echo "🧪 Checking the frontend-safe schema-types transform..."

if ! generate_schema_types "$REPO_ROOT/amplify/data" "$OUTPUT_DIR"; then
  echo "❌ Generation failed."
  exit 1
fi

echo "🔎 Validating the generated resource.ts..."
if ! validate_generated_resource "$OUTPUT_DIR/resource.ts"; then
  echo "❌ Validation failed — this would break every client pulling from platform-config."
  exit 1
fi

echo "✅ Schema-types generate and validate passed."
