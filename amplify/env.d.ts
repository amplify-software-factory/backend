/**
 * Ambient declarations for Amplify's generated virtual modules.
 *
 * `$amplify/env/<function>` modules are generated at synth time by `ampx` — sandbox or
 * pipeline-deploy — and carry typed environment variables per Lambda. CI runs `tsc --noEmit` *before*
 * synth (see `amplify.yml`), so without this stub every `$amplify/env/*` import fails with TS2307
 * and the typecheck gate can never pass on a clean checkout.
 *
 * One wildcard covers every function, current and future, so adding a Lambda needs no change here.
 * Once the real generated module exists, the `$amplify/*` path alias in `tsconfig.json` resolves to
 * it and its precise types win; this is only the fallback before codegen has run.
 *
 * The shape mirrors what Amplify injects — AWS runtime credentials plus the data client name — with
 * an index signature for each function's own variables. Type-checking never verifies which vars are
 * actually injected; that is enforced at runtime by each function's Zod validation at cold start
 */
declare module '$amplify/env/*' {
  export const env: {
    AMPLIFY_DATA_DEFAULT_NAME: string
    AWS_ACCESS_KEY_ID: string
    AWS_REGION: string
    AWS_SECRET_ACCESS_KEY: string
    AWS_SESSION_TOKEN: string
    [key: string]: string
  }
}
