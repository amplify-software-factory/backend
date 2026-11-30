#!/bin/bash
# =============================================================================
# schema-generate.sh
#
# Generates the frontend-safe schema-types bundle to a real directory you can open
# and copy, using the SAME transform and validation the CI publisher runs
# (lib/generate-schema-types.sh). No network, no push, no AWS.
#
# The local counterpart to publish-platform-config.sh.
#
# Usage:
#   pnpm schema:generate                                  → .schema-types/ (gitignored)
#   pnpm schema:generate ../app/src/schema-types    → straight into a client
#
# The argument is the exact output directory. Nothing is inferred from it, and the
# directory is replaced rather than merged — a stale file left behind from an older
# schema is the one failure this cannot warn you about.
#
# WARNING: **this writes types, not config.** A client needs `amplify_outputs.json`
# as well, and that only comes from a deploy. Types alone compile and connect to
# nothing, which reads as a broken backend rather than a missing file.
#
# WARNING: **a hand-copied bundle can disagree with what is deployed.** CI's publish
# to platform-config is the source of truth precisely because it runs after a
# successful deploy. This runs against your working tree, which may be ahead of,
# behind, or divergent from the API a client will actually talk to. Fine for local
# iteration; never the thing you ship from.
#
# In a client, both `amplify_outputs.json` and `src/schema-types/` are gitignored and pulled from platform-config.
# =============================================================================

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"

# shellcheck source=scripts/lib/generate-schema-types.sh
source "$SCRIPT_DIR/../lib/generate-schema-types.sh"

# Default lands in a gitignored directory at the repo root, so a plain run leaves
# nothing for someone to commit by accident.
OUTPUT_DIR="${1:-$REPO_ROOT/.schema-types}"

echo "📝 Writing frontend-safe schema-types"
echo "   from: $REPO_ROOT/amplify/data"
echo "   to:   $OUTPUT_DIR"
echo ""

# Replaced, not merged. A model group renamed in the schema would otherwise leave
# its old file behind, and a client importing the stale name would still compile.
if [ -d "$OUTPUT_DIR" ]; then
  echo "🧹 Clearing the existing directory..."
  rm -rf "$OUTPUT_DIR"
fi

if ! generate_schema_types "$REPO_ROOT/amplify/data" "$OUTPUT_DIR"; then
  echo "❌ Generation failed."
  exit 1
fi

echo ""
echo "🔎 Validating the generated resource.ts..."
if ! validate_generated_resource "$OUTPUT_DIR/resource.ts"; then
  echo ""
  echo "❌ Validation failed. The files are still on disk so you can read them:"
  echo "   $OUTPUT_DIR/resource.ts"
  echo "   Nothing was copied anywhere else."
  exit 1
fi

echo ""
echo "✅ Wrote $(find "$OUTPUT_DIR" -name '*.ts' | wc -l | tr -d ' ') files to $OUTPUT_DIR"
find "$OUTPUT_DIR" -name '*.ts' | sort | sed "s|^$OUTPUT_DIR/|   |"
echo ""
echo "   A client needs amplify_outputs.json too — that comes from a deploy, not from here."
