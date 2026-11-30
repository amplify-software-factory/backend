/**
 * export-api-error-catalog.mts
 *
 * Writes the API error catalog as JSON. publish-platform-config.sh publishes the file beside amplify_outputs.json.
 *
 * Usage:  pnpm exec tsx scripts/ci/export-api-error-catalog.mts <out-file>
 *
 * Shape (sorted by code, so a republish with no catalog change is a byte-identical file and no commit):
 *   { "categories": [{ "category", "guidance" }], "errors": [{ "code", "category", "message", "hint", "retryable" }] }
 */
import { writeFileSync } from 'node:fs'
import { API_ERROR_CATEGORIES, API_ERRORS } from '../../amplify/functions/shared/api-error-catalog'

const outFile = process.argv[2]

if (!outFile) {
  console.error('❌ Missing required argument: the output file')
  console.error('   Usage: pnpm exec tsx scripts/ci/export-api-error-catalog.mts <out-file>')
  process.exit(1)
}

const categories = Object.entries(API_ERROR_CATEGORIES)
  .sort(([a], [b]) => a.localeCompare(b))
  .map(([category, guidance]) => ({ category, guidance }))

const errors = Object.entries(API_ERRORS)
  .sort(([a], [b]) => a.localeCompare(b))
  .map(([code, { category, hint, message, retryable }]) => ({
    category,
    code,
    hint,
    message,
    retryable,
  }))

writeFileSync(outFile, `${JSON.stringify({ categories, errors }, null, 2)}\n`)
console.log(
  `✅ Wrote ${errors.length} error codes in ${categories.length} categories to ${outFile}`,
)
