#!/bin/bash
# =============================================================================
# publish-platform-config.sh
#
# Publishes amplify_outputs.json, the API error catalog and the frontend-safe schema types to <githubOrg>/platform-config.
# amplify.yml's postBuild runs it after a successful deploy.
#
# Usage:  scripts/ci/publish-platform-config.sh <branch>
#   <branch>  main | prod. The target folder is backend-config/<branch>/ in platform-config.
#
# Env:
#   GITHUB_TOKEN   WRITE access to platform-config, set in Amplify Console → Environment variables. The clients'
#                  read-only token is a different credential.
#   GITHUB_ORG     optional, default `githubOrg` in amplify/config/project-config.ts
#   PLATFORM_REPO  optional, default platform-config. Same names as platform-config/scripts/pull-config.sh.
#
# Writes to platform-config/backend-config/<branch>/: amplify_outputs.json, api-errors.json, and schema-types/
# (resource.ts, enum-values.ts, enums.ts, custom-types.ts, models/*.ts, client-schema.ts).
#
# A missing token skips the publish and exits 0. That is deliberate: a deploy that
# succeeded should not be reported as failed because a credential is absent. A
# *broken schema* does fail, because publishing one breaks every client.
# =============================================================================

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=scripts/lib/generate-schema-types.sh
source "$SCRIPT_DIR/../lib/generate-schema-types.sh"
# shellcheck source=scripts/lib/read-project-config.sh
source "$SCRIPT_DIR/../lib/read-project-config.sh"

# Organization and repository kept apart, and defaulted rather than hardcoded as one
# slug, for the same reason `app/scripts/pull-config.sh` splits them: the
# organization and `app`, a repository beside this one, are a single string apart. This script held `app/platform-config` — the org replaced by a sibling
# repo's name — and it went unnoticed because postBuild never reached it until the first
# successful deploy on 2026-09-09.
GITHUB_ORG="${GITHUB_ORG:-$(read_project_config githubOrg)}"
PLATFORM_REPO="${PLATFORM_REPO:-platform-config}"
PLATFORM_SLUG="$GITHUB_ORG/$PLATFORM_REPO"

BRANCH="${1:-}"

# --- Validate input and environment ---
if [ -z "$BRANCH" ]; then
  echo "❌ Missing required argument: branch"
  echo "   Usage: $0 <main|prod>"
  exit 1
fi

if [ -z "${GITHUB_TOKEN:-}" ]; then
  echo "⚠️  GITHUB_TOKEN not set — skipping the publish to $PLATFORM_SLUG."
  echo "   Set it in Amplify Console → App settings → Environment variables."
  echo "   The deploy itself succeeded; clients will pull stale config until this runs."
  exit 0
fi

if [ ! -f "amplify_outputs.json" ]; then
  echo "❌ amplify_outputs.json not found in $(pwd)."
  echo "   postBuild must run 'ampx generate outputs' before this script."
  exit 1
fi

# The parse check inside validate_generated_resource is best-effort when the
# toolchain is missing — it warns and continues. This is the one path that reaches
# every client, so require the toolchain up front and fail before any network work
# rather than publish past a silently-skipped gate.
if ! command -v node >/dev/null 2>&1 || ! node -e 'require("typescript")' >/dev/null 2>&1; then
  echo "❌ node and the 'typescript' package are required to validate before publishing."
  echo "   Run from the repo root with dependencies installed."
  exit 1
fi

echo "📦 Publishing $BRANCH config to $PLATFORM_SLUG..."

TEMP_DIR=$(mktemp -d)
cleanup() {
  rm -rf "$TEMP_DIR"
}
trap cleanup EXIT

# --- Clone platform-config ---
# --quiet so the token-bearing URL never reaches a build log on success, and stderr
# is suppressed on failure for the same reason. `if !` keeps the real exit code.
echo "📥 Cloning $PLATFORM_SLUG..."
if ! git clone --depth 1 --quiet \
  "https://x-access-token:${GITHUB_TOKEN}@github.com/${PLATFORM_SLUG}.git" "$TEMP_DIR" 2>/dev/null; then
  echo "❌ Could not clone $PLATFORM_SLUG."
  echo "   **The deploy itself succeeded** — the infrastructure is live and this is the publish step."
  echo "   Three things to check, in order:"
  echo "     1. Does $PLATFORM_SLUG exist? Confirm the org, which is not a sibling repo's name."
  echo "     2. Does GITHUB_TOKEN have WRITE access to it? The clients' read-only token is a"
  echo "        different credential."
  echo "     3. Has the token expired? Amplify Console → App settings → Environment variables."
  echo "   Clients keep pulling the previous config until this succeeds."
  exit 1
fi

TARGET_DIR="$TEMP_DIR/backend-config/$BRANCH"
mkdir -p "$TARGET_DIR"

# --- Copy the deploy outputs ---
echo "📄 Copying amplify_outputs.json..."
cp amplify_outputs.json "$TARGET_DIR/"

# --- Generate and validate the schema types ---
echo "🔗 Generating schema-types..."
if ! generate_schema_types "amplify/data" "$TARGET_DIR/schema-types"; then
  echo "❌ Generation failed — aborting before the push."
  exit 1
fi

echo "🔎 Validating the generated resource.ts..."
if ! validate_generated_resource "$TARGET_DIR/schema-types/resource.ts"; then
  echo "❌ Validation failed — aborting before the push."
  echo "   Nothing was published, so clients keep the last good config."
  exit 1
fi

# --- Export the API error catalog ---
# environment, because main ships a code before prod does.
echo "🧾 Exporting api-errors.json..."
if ! pnpm exec tsx "$SCRIPT_DIR/export-api-error-catalog.mts" "$TARGET_DIR/api-errors.json"; then
  echo "❌ Could not export the error catalog — aborting before the push."
  echo "   Nothing was published, so clients keep the last good config."
  exit 1
fi

# --- Commit and push ---
cd "$TEMP_DIR"

# Local to this clone — never touches the runner's global git config.
# Assigned first: `set -e` ignores a failed substitution inside an argument, and would commit as `ci@.invalid`.
PROJECT_IDENTIFIER="$(read_project_config identifier)"
PROJECT_DISPLAY_NAME="$(read_project_config displayName)"
git config user.email "ci@$PROJECT_IDENTIFIER.invalid"
git config user.name "$PROJECT_DISPLAY_NAME CI"

# platform-config uses `main`, but resolve it rather than assume it.
if git rev-parse --verify --quiet HEAD >/dev/null; then
  DEFAULT_BRANCH=$(git rev-parse --abbrev-ref HEAD)
else
  # An empty repository has no commit for HEAD to resolve, and its local branch name comes from the runner's git
  # config. Pin it to `main` so the first push creates the branch clients read.
  DEFAULT_BRANCH=main
  git checkout --quiet -B "$DEFAULT_BRANCH"
fi

git add .
if git diff --staged --quiet; then
  echo "✅ Nothing changed — no commit needed."
else
  git commit --quiet -m "Update $BRANCH config from backend deploy ($(date -u +%Y-%m-%dT%H:%M:%SZ))"
  git push --quiet origin "$DEFAULT_BRANCH"
  echo "✅ Published to $PLATFORM_SLUG/backend-config/$BRANCH on '$DEFAULT_BRANCH'."
fi
