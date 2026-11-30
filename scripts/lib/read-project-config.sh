#!/bin/bash
# read-project-config.sh
#
# Shared library, not runnable on its own. `source` it, then `read_project_config <field>` prints one top-level
# string from amplify/config/project-config.ts, so a script never holds a second copy of the product's identity.
# Node strips the types itself; the file imports nothing, so no build step is needed.

# Resolved once, when sourced, so a caller that later changes directory still finds the file.
PROJECT_CONFIG_PATH="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)/amplify/config/project-config.ts"

read_project_config() {
  node -e '
    import(process.argv[1]).then(({ projectConfig }) => {
      const value = projectConfig[process.argv[2]]
      if (typeof value !== "string") {
        console.error(`❌ projectConfig.${process.argv[2]} is not a string`)
        process.exit(1)
      }
      process.stdout.write(value)
    })
  ' "$PROJECT_CONFIG_PATH" "$1"
}
