import { defineConfig } from 'vitest/config'

// The `.mts` extension is load-bearing. The repo root is CommonJS and this file is ESM. Vite's config loader
// errors on that mix, and `.mts` makes this file load as a module without making the whole root ESM.
export default defineConfig({
  test: {
    environment: 'node',
    include: ['amplify/**/__tests__/**/*.test.ts', 'scripts/**/__tests__/**/*.test.ts'],
  },
})
