import { defineConfig } from '@playwright/test'
import { loadEnv } from 'vite'

// The Normal_Build preview (4173) is the default for the main suite. The
// Test_Build preview (4174) is used only by specs that need failure or delay
// injection, and the Test_Build dev server (5173) is the StrictMode exception:
// React double-invokes effects only in development.
//
// Playwright 1.65 exposes `webServer` only at the top level. One array holds all
// three servers; projects pick their server through testMatch/testIgnore and
// use.baseURL.
const NORMAL_PORT = Number(process.env.GHOSTBOARD_E2E_NORMAL_PORT ?? 4173)
const TEST_PORT = 4174
const DEV_PORT = 5173

// Keep the profiles isolated even on machines where the default port is occupied.
if (!Number.isInteger(NORMAL_PORT) || NORMAL_PORT < 1024 || NORMAL_PORT > 65535
  || NORMAL_PORT === TEST_PORT || NORMAL_PORT === DEV_PORT) {
  throw new Error('GHOSTBOARD_E2E_NORMAL_PORT must be a port from 1024 to 65535 distinct from 4174 and 5173.')
}

const liveTestMatch: string[] = []
if (process.env.GHOSTBOARD_E2E_LIVE_SYNC === '1') {
  liveTestMatch.push('**/sync-recovery.spec.ts')
}
if (process.env.GHOSTBOARD_E2E_LIVE_DIGEST === '1') {
  liveTestMatch.push('**/digest-hosted.spec.ts')
}
const liveBrowserChecks = liveTestMatch.length > 0
const syncDisabled = { VITE_SUPABASE_URL: '', VITE_SUPABASE_ANON_KEY: '' }
const syncConfig = liveBrowserChecks ? { ...syncDisabled } : syncDisabled
if (liveBrowserChecks) {
  const local = loadEnv('test', process.cwd(), 'VITE_SUPABASE_')
  for (const key of ['VITE_SUPABASE_URL', 'VITE_SUPABASE_ANON_KEY'] as const) {
    const value = local[key]?.trim()
    if (!value) {
      throw new Error(`Hosted browser verification requires ${key} in .env.local.`)
    }
    syncConfig[key] = value
    process.env[key] = value
  }
}

const inheritedEnv = Object.fromEntries(
  Object.entries(process.env).filter((entry): entry is [string, string] => entry[1] !== undefined),
)

export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: { trace: 'on-first-retry' },
  webServer: [
    {
      command: `npm run build && npx vite preview --host 127.0.0.1 --port ${NORMAL_PORT} --strictPort`,
      url: `http://127.0.0.1:${NORMAL_PORT}`,
      reuseExistingServer: false,
      timeout: 180_000,
      env: {
        ...inheritedEnv,
        VITE_GHOSTBOARD_REPOSITORY: 'dexie',
        VITE_GHOSTBOARD_TEST_HOOKS: 'false',
        ...syncConfig,
      },
    },
    {
      // Vite 8.4 locks previews by project even with separate output dirs.
      // Playwright still owns this server and requires its exact port to be free.
      command: `npx vite build --outDir dist-test --emptyOutDir && npx vite preview --host 127.0.0.1 --port ${TEST_PORT} --outDir dist-test --strictPort --bypass-lock`,
      url: `http://127.0.0.1:${TEST_PORT}`,
      reuseExistingServer: false,
      timeout: 180_000,
      env: {
        ...inheritedEnv,
        VITE_GHOSTBOARD_REPOSITORY: 'mock',
        VITE_GHOSTBOARD_TEST_HOOKS: 'true',
        ...syncDisabled,
      },
    },
    {
      command: `npx vite --host 127.0.0.1 --port ${DEV_PORT} --strictPort`,
      url: `http://127.0.0.1:${DEV_PORT}`,
      reuseExistingServer: false,
      timeout: 120_000,
      env: {
        ...inheritedEnv,
        VITE_GHOSTBOARD_REPOSITORY: 'mock',
        VITE_GHOSTBOARD_TEST_HOOKS: 'true',
        ...syncDisabled,
      },
    },
  ],
  projects: [
    {
      name: 'normal-build',
      use: { baseURL: `http://127.0.0.1:${NORMAL_PORT}` },
      ...(liveBrowserChecks
        ? { testMatch: liveTestMatch }
        : {
          testIgnore: [
            '**/*.test-build.spec.ts',
            '**/strict-mode.spec.ts',
            '**/sync-recovery.spec.ts',
            '**/digest-hosted.spec.ts',
          ],
        }),
    },
    {
      name: 'test-build',
      use: { baseURL: `http://127.0.0.1:${TEST_PORT}` },
      testMatch: '**/*.test-build.spec.ts',
    },
    {
      name: 'test-build-dev',
      use: { baseURL: `http://127.0.0.1:${DEV_PORT}` },
      testMatch: '**/strict-mode.spec.ts',
    },
  ],
})
