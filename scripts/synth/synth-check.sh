#!/bin/bash
# =============================================================================
# synth-check.sh
#
# Runs the GraphQL transformer locally: the relationship, @auth and required-field checks that only `ampx` runs.
# `tsc`, Biome, the unit tests and `schema:check` do not catch them.
#
# The transformer errors are thrown while the CDK constructs are built, not while CloudFormation runs. Executing
# amplify/backend.ts is therefore enough. It needs the three context values that `ampx` normally supplies, and it
# touches no AWS account. It reports one error at a time, because the transformer throws on the first failing model.
#
# Wired into Lefthook's pre-push, beside `schema`. Not in amplify.yml: CI's `ampx pipeline-deploy` runs the same
# transformer as its first step, so a gate there would synth twice for one verdict.
#
# Usage:  pnpm synth:check
#   0      the transformer accepts the schema — synth would pass in CI
#   non-0  the deploy would die at synth, with the same message CI prints
# =============================================================================
set -euo pipefail

cd "$(dirname "$0")/../.."

# The values `ampx` injects as CDK context. Names only — nothing is deployed, so they
# need to be present rather than to match a real environment.
#
# `branch` rather than `sandbox` deliberately: CI runs `pipeline-deploy --branch`, and the
# point of this script is to give the same verdict CI will. Both were checked and agree
# today, so this is about not depending on that staying true.
export CDK_CONTEXT_JSON='{"amplify-backend-namespace":"synthcheck","amplify-backend-name":"local","amplify-backend-type":"branch"}'

# Templates are written so the cycle check below can read them. A temp directory rather
# than the repo's own .amplify/, which belongs to a real sandbox deploy.
ASSEMBLY_DIR=$(mktemp -d)
trap 'rm -rf "$ASSEMBLY_DIR"' EXIT
export CDK_OUTDIR="$ASSEMBLY_DIR"

echo "🏗  Building the backend's constructs, which is what runs the transformer..."

# The interesting output is the `Caused by:` chain; the CDK stack trace under it is
# noise for this purpose. Keep both, but lead with the cause.
if output=$(pnpm exec tsx amplify/backend.ts 2>&1); then
  echo "✅ Synth check passed — the transformer accepts the schema."

  # Building the constructs does not order the stacks, so a cycle between nested stacks
  # survives everything above it and fails at deploy. The script says what it costs us.
  echo "🔁 Checking nested stacks for circular dependencies..."
  node scripts/synth/find-stack-cycles.mjs "$ASSEMBLY_DIR"
  exit $?
fi

echo "❌ Synth would fail. The transformer rejected the schema:"
echo

# Amplify base64-encodes the real cause into `serializedError`. Decoding it is the only
# way to get the message without the CDK stack trace wrapped around it.
encoded=$(echo "$output" | grep -oE "serializedError: '[A-Za-z0-9+/=]+'" | head -1 | sed "s/serializedError: '//; s/'$//")

if [ -n "$encoded" ] && decoded=$(echo "$encoded" | base64 -d 2>/dev/null); then
  echo "$decoded" | node -e '
    let raw = ""
    process.stdin.on("data", (chunk) => { raw += chunk })
    process.stdin.on("end", () => {
      const cause = JSON.parse(raw).cause ?? {}
      console.log(`   ${cause.name ?? "error"}`)
      console.log()
      for (const line of (cause.message ?? "").split("\n")) {
        console.log(`   ${line}`)
      }
    })
  '
else
  # No serialized cause: a plain CDK or TypeScript failure rather than a transformer one.
  echo "$output" | tail -30
fi

echo
echo "Re-run after fixing. The transformer stops at the first model that fails, so there"
echo "may be more than one."
exit 1
