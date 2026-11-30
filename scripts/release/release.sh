#!/bin/bash
# =============================================================================
# release.sh
#
# Merges main into prod and pushes both branches; Amplify CI deploys from there. Aborts cleanly on a
# conflict, leaving you back on main with nothing half-done.
#
# Usage:
#   pnpm release
# =============================================================================

set -euo pipefail

COMMIT_MSG=${1:-"Sync main → prod"}

echo "🚀 Release — merging main into prod"
echo ""

# --- 0. Confirm ---
read -p "⚠️  This merges main into prod and pushes both. Continue? (y/n) " -n 1 -r
echo
if [[ ! $REPLY =~ ^[Yy]$ ]]; then
  echo "❌ Aborted"
  exit 0
fi

# --- 1. Switch to main ---
CURRENT_BRANCH=$(git rev-parse --abbrev-ref HEAD)
if [ "$CURRENT_BRANCH" != "main" ]; then
  echo "🔀 Switching to main (was on $CURRENT_BRANCH)..."
  git checkout main
fi

# --- 2. Commit and push main if dirty ---
if ! git diff --quiet || ! git diff --staged --quiet; then
  echo "📝 Committing changes on main..."
  git add -A
  git commit -m "$COMMIT_MSG"
else
  echo "✅ main is clean, nothing to commit"
fi

echo "⬆️  Pushing main..."
git push origin main

# --- 3. Merge main → prod and push ---
echo "🔀 Switching to prod..."
git checkout prod

echo "⬇️  Pulling latest prod..."
git pull origin prod

echo "🔀 Merging main into prod..."
if ! git merge main -m "Merge main → prod — $COMMIT_MSG"; then
  echo ""
  echo "❌ Merge conflict. Aborting the merge and returning to main."
  git merge --abort
  git checkout main
  echo ""
  echo "Resolve it by hand with:"
  echo ""
  echo "  git checkout prod"
  echo "  git merge main"
  echo "  # fix the conflicts"
  echo "  git add ."
  echo "  git commit"
  echo "  git push origin prod"
  echo "  git checkout main"
  echo ""
  exit 1
fi

echo "⬆️  Pushing prod..."
git push origin prod

# --- 4. Back to main ---
echo "🔀 Switching back to main..."
git checkout main

echo ""
echo "✅ Released. Watch the prod build in the Amplify Console."
