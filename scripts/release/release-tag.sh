#!/bin/bash
# =============================================================================
# release-tag.sh
#
# Creates an annotated SemVer tag and pushes it.
#
# Usage:
#   pnpm release:tag <version> [environment] [message]
#
# Examples:
#   pnpm release:tag 0.2.0-main.1 main "Schema iteration"
# =============================================================================

set -euo pipefail

VERSION="${1:-}"
ENVIRONMENT=${2:-prod}
MESSAGE="${3:-}"

# --- Validate input ---
if [ -z "$VERSION" ]; then
  echo "❌ Missing version argument."
  echo ""
  echo "Usage:"
  echo "  pnpm release:tag <version> [environment] [message]"
  echo ""
  echo "Examples:"
  echo "  pnpm release:tag 0.2.0 prod \"Organization onboarding\""
  echo "  pnpm release:tag 0.2.0-main.1 main \"Schema iteration\""
  exit 1
fi

if [ "$ENVIRONMENT" != "main" ] && [ "$ENVIRONMENT" != "prod" ]; then
  echo "❌ Environment must be 'main' or 'prod', got: $ENVIRONMENT"
  exit 1
fi

if [ -z "$MESSAGE" ]; then
  if [[ "$VERSION" == *"-main"* ]]; then
    MESSAGE="Main release: $VERSION"
  else
    MESSAGE="Production release: $VERSION"
  fi
fi

# --- Tag conflict check ---
if git rev-parse "v$VERSION" >/dev/null 2>&1; then
  echo "❌ Tag v$VERSION already exists."
  echo ""
  echo "Existing tag:"
  git show "v$VERSION" --no-patch --format="  %h %s (%ai)"
  exit 1
fi

# --- Branch check ---
CURRENT_BRANCH=$(git rev-parse --abbrev-ref HEAD)
if [ "$ENVIRONMENT" = "prod" ] && [ "$CURRENT_BRANCH" != "prod" ]; then
  echo "⚠️  You're on '$CURRENT_BRANCH' but tagging a production release."
  echo "   Production tags are expected from 'prod'."
  read -p "   Continue anyway? (y/n) " -n 1 -r
  echo
  [[ ! $REPLY =~ ^[Yy]$ ]] && exit 1
elif [ "$ENVIRONMENT" = "main" ] && [ "$CURRENT_BRANCH" != "main" ]; then
  echo "⚠️  You're on '$CURRENT_BRANCH' but tagging a main release."
  echo "   Main tags are expected from 'main'."
  read -p "   Continue anyway? (y/n) " -n 1 -r
  echo
  [[ ! $REPLY =~ ^[Yy]$ ]] && exit 1
fi

# --- Create and push ---
echo "🏷️  Creating tag v$VERSION..."
git tag -a "v$VERSION" -m "$MESSAGE"

echo "⬆️  Pushing tag..."
git push origin "v$VERSION"

echo ""
echo "✅ Tagged v$VERSION."
echo "   Record what shipped under this heading in CHANGELOG.md if you haven't yet."
