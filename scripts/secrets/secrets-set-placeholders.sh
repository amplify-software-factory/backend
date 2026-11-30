#!/bin/bash
# secrets-set-placeholders.sh
#
# Writes a placeholder for each of the eight secrets the backend reads that does not exist yet, so a first deploy
# reaches a green build before Google, Apple and Stripe are registered. Without them the auth or data stack fails with
# ParameterNotFound. It never overwrites: a secret that exists, real or placeholder, is left as it is.
#
# Nobody runs it by hand:
#   pnpm sandbox runs it for your sandbox                            (no arguments)
#   amplify.yml runs it before every branch deploy                   (--app "$AWS_APP_ID" "$AWS_BRANCH")
#
# A hosted secret counts as existing when it is set app-wide or for that branch. A missing one is written app-wide,
# so a branch-only value set later still wins. Replace a placeholder with a real value in the Amplify Console
# (Hosting → Secrets) or with `pnpm exec ampx sandbox secret set <NAME>`.
#
# Why placeholders are enough: the secret fetcher only checks that a parameter exists. Cognito stores the Google and
# Apple values without contacting either provider. Sign-in through them fails until real values are set, which is
# the right failure. The two Stripe values are read by a Lambda at cold start, so a placeholder deploys and then
# fails closed on the first call.
set -euo pipefail

cd "$(dirname "$0")/../.."

# shellcheck source=write-amplify-secret.sh
. ./scripts/secrets/write-amplify-secret.sh
# shellcheck source=../lib/read-project-config.sh
. ./scripts/lib/read-project-config.sh

MODE="${1:-sandbox}"
APP_ID="${2:-}"
BRANCH="${3:-}"

# Real in shape, obviously fake in content.
GOOGLE_CLIENT_ID='000000000000-placeholder.apps.googleusercontent.com'
GOOGLE_CLIENT_SECRET='PLACEHOLDER-not-a-real-google-secret'
APPLE_CLIENT_ID="$(read_project_config mobileScheme).placeholder.service"
APPLE_KEY_ID='ABCDE12345'
APPLE_TEAM_ID='ABCDE67890'
# The prefixes are real. The Stripe Lambda rejects a value of the wrong kind at cold start, by name.
STRIPE_SECRET_KEY='sk_test_placeholder_not_a_real_stripe_key'
STRIPE_WEBHOOK_SECRET='whsec_placeholder_not_a_real_signing_secret'

SECRET_NAMES=(
  GOOGLE_CLIENT_ID
  GOOGLE_CLIENT_SECRET
  APPLE_CLIENT_ID
  APPLE_KEY_ID
  APPLE_TEAM_ID
  APPLE_PRIVATE_KEY
  STRIPE_SECRET_KEY
  STRIPE_WEBHOOK_SECRET
)

# Generated only when missing, so a real private key shape reaches Cognito.
placeholder_value() {
  if [ "$1" = "APPLE_PRIVATE_KEY" ]; then
    openssl ecparam -name prime256v1 -genkey -noout 2>/dev/null | openssl pkcs8 -topk8 -nocrypt
  else
    printf '%s' "${!1}"
  fi
}

warn_placeholder() {
  echo "   ⚠️  $1 is a placeholder: its provider stays off until a real value replaces it."
}

if [ "$MODE" = "--app" ]; then
  # In the Amplify build the id comes from Amplify itself, and its service role may not read the app.
  if [ -z "${CI:-}" ]; then require_app_id "$APP_ID"; fi
  if [ -z "$APP_ID" ]; then
    echo "❌ --app <app-id> is required."
    exit 1
  fi
  echo "🔐 Checking ${#SECRET_NAMES[@]} secrets on $APP_ID${BRANCH:+ ($BRANCH)}..."
  for name in "${SECRET_NAMES[@]}"; do
    shared_path="$(shared_secret_path "$APP_ID" "$name")"
    if hosted_secret_exists "$shared_path"; then continue; fi
    if [ -n "$BRANCH" ]; then
      # An assignment, so a branch-path mismatch stops the script instead of passing for a missing secret.
      branch_path="$(branch_secret_path "$APP_ID" "$BRANCH" "$name")"
      if hosted_secret_exists "$branch_path"; then continue; fi
    fi
    put_hosted_secret "$shared_path" "$(placeholder_value "$name")" create-only
    warn_placeholder "$name"
  done
  exit 0
fi

if [ "$MODE" != "sandbox" ]; then
  echo "❌ Unknown argument: $MODE"
  echo "   Usage: $0 [--app <app-id> [branch]]"
  exit 1
fi

if ! existing="$(pnpm exec ampx sandbox secret list 2>&1)"; then
  echo "❌ Could not list the sandbox secrets:"
  echo "$existing"
  exit 1
fi
echo "🔐 Checking ${#SECRET_NAMES[@]} sandbox secrets..."
for name in "${SECRET_NAMES[@]}"; do
  if grep -Eq "^ *- ${name}\$" <<<"$existing"; then continue; fi
  if ! output="$(placeholder_value "$name" | pnpm exec ampx sandbox secret set "$name" 2>&1)"; then
    echo "❌ Could not set the sandbox secret $name:"
    echo "$output"
    exit 1
  fi
  warn_placeholder "$name"
done
