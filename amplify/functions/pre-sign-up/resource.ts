import { defineFunction } from '@aws-amplify/backend'

/**
 * pre-sign-up: the Cognito trigger that links a Google or Apple sign-in to the account holding that email.
 *
 * WARNING: **`timeoutSeconds` must not exceed 5 — Cognito's synchronous-trigger limit, and not
 * configurable.** A longer value buys a worse failure, not patience: Cognito abandons the sign-up at five
 * while the Lambda keeps running and may still complete the link, and the retry then re-enters a handler with
 * no idempotency key. `memoryMB: 512` is where the headroom comes from instead — three Cognito calls on a cold
 * start have to fit.
 *
 * `resourceGroupName: 'auth'` is safe here in a way it would not be for anything writing a table, because this
 * function touches **Cognito only** — no auth→data edge, so no cycle. It is the only trigger in this backend
 * for that reason. Attached by `defineAuth({ triggers })`, which brings the invoke permission with it.
 */
export const preSignUp = defineFunction({
  entry: './handler.ts',
  memoryMB: 512,
  name: 'pre-sign-up',
  resourceGroupName: 'auth',
  timeoutSeconds: 5,
})
