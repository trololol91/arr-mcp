import {defineConfig} from '@playwright/test';

// Run it with scripts/e2e.sh, which starts the app and the stand-ins. Main flows only: details
// belong in the unit tests.
const ci = (process.env.CI ?? '') !== '';

export default defineConfig({
    testDir: '.',
    outputDir: '../test-results',
    globalSetup: './setup.ts',
    // One at a time: clients with the same token share one session, so parallel clients could get
    // each other's answers.
    workers: 1,
    forbidOnly: ci,
    retries: ci ? 1 : 0,
    timeout: 30_000,
    globalTimeout: 4 * 60_000,
    expect: {timeout: 10_000},
    reporter: 'list',
    use: {
        viewport: {width: 390, height: 844},
        trace: ci ? 'on-first-retry' : 'retain-on-failure'
    }
});
