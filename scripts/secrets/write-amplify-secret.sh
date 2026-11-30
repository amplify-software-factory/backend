#!/bin/bash
# =============================================================================
# write-amplify-secret.sh
#
# Shared library — not runnable on its own. `source` it from:
#   - secrets-set-placeholders.sh   the eight placeholders, app-wide (shared scope), only where missing
#   (branch-scoped writes use branch_secret_path, for secrets that differ per branch)
#
# Writes an Amplify Gen 2 secret for a hosted branch straight into SSM Parameter Store, where the Amplify
# console reads it from — so setting secrets is one command instead of pasting values into Hosting → Secrets.
# The two path shapes are Amplify's documented convention:
#
#   all branches   /amplify/shared/<app-id>/<NAME>
#   one branch     /amplify/<app-id>/<branch>-branch-<hash>/<NAME>
#
# WARNING: **<hash> is Amplify's, not ours.** `@aws-amplify/platform-core` derives it as the first 10 hex
# characters of sha512(app-id + branch) (`getHash` in backend_identifier_conversions.js, marked "DO NOT
# CHANGE" upstream because every stack name depends on it). Computing it here lets a branch's secret exist
# before its first deploy. `branch_secret_path` cross-checks the result against the branch's deployed stack
# whenever one exists and refuses on a mismatch, so an upstream change fails loudly instead of writing a
# secret nothing reads.
#
# Values never reach argv (visible in `ps`) or stdout: they go through a 0600 temp file read with file://.
#
# Exposes:
#   require_app_id <app-id>                     ❌ unless it names an Amplify app in this account/region
#   shared_secret_path <app-id> <name>
#   branch_secret_path <app-id> <branch> <name> ❌ on a stack-name mismatch
#   hosted_secret_exists <path>                 exit 0 when the parameter exists
#   put_hosted_secret <path> <value> <mode>     mode: overwrite | create-only
# =============================================================================

require_app_id() {
  local app_id="$1"
  if [ -z "$app_id" ]; then
    echo "❌ --app <app-id> is required (Amplify console → the backend app → App settings → General)."
    return 1
  fi
  if ! aws amplify get-app --app-id "$app_id" --query 'app.name' --output text >/dev/null 2>&1; then
    echo "❌ No Amplify app '$app_id' in this account/region (check AWS_PROFILE / AWS_REGION)."
    return 1
  fi
}

shared_secret_path() {
  printf '/amplify/shared/%s/%s' "$1" "$2"
}

branch_secret_path() {
  local app_id="$1" branch="$2" name="$3"
  local hash stack_arn
  hash="$(node -e 'const { createHash } = require("node:crypto"); process.stdout.write(createHash("sha512").update(process.argv[1]).update(process.argv[2]).digest("hex").slice(0, 10))' "$app_id" "$branch")"

  # Cross-check against the deployed stack, when there is one.
  stack_arn="$(aws amplify get-branch --app-id "$app_id" --branch-name "$branch" --query 'branch.backend.stackArn' --output text 2>/dev/null || true)"
  if [ -n "$stack_arn" ] && [ "$stack_arn" != "None" ] && [[ "$stack_arn" != *"-${branch}-branch-${hash}/"* ]]; then
    echo "❌ Computed branch hash '$hash' does not match the deployed stack ($stack_arn)." >&2
    echo "   Amplify changed how it derives branch paths; nothing was written. See write-amplify-secret.sh." >&2
    return 1
  fi

  printf '/amplify/%s/%s-branch-%s/%s' "$app_id" "$branch" "$hash" "$name"
}

hosted_secret_exists() {
  aws ssm get-parameter --name "$1" --query 'Parameter.Name' --output text >/dev/null 2>&1
}

put_hosted_secret() {
  local path="$1" value="$2" mode="$3"
  local value_file
  value_file="$(umask 077 && mktemp)"
  printf '%s' "$value" >"$value_file"

  # Empty-array expansion below is guarded for macOS's bash 3.2 under `set -u`.
  local overwrite_flag=()
  if [ "$mode" = "overwrite" ]; then overwrite_flag=(--overwrite); fi

  if aws ssm put-parameter --name "$path" --type SecureString --value "file://$value_file" \
    ${overwrite_flag[@]+"${overwrite_flag[@]}"} >/dev/null; then
    rm -f "$value_file"
    return 0
  fi
  rm -f "$value_file"
  return 1
}
