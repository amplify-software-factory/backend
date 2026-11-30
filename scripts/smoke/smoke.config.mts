export const smokeConfig = {
  /** Workspace-relative, from the backend's parent directory. */
  outputs: {
    main: 'platform-config/backend-config/main/amplify_outputs.json',
    prod: 'platform-config/backend-config/prod/amplify_outputs.json',
    sandbox: 'backend/amplify_outputs.json',
  },
  /** Every temporary account's email starts with this, so a killed run's leftovers can be swept. */
  temporaryEmailPrefix: 'smoke-human-',
}
