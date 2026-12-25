import {defineConfig} from '@playwright/test';

// Run it with scripts/e2e.sh, which starts the app and the stand-ins. Main flows only: details
// belong in the unit tests.
const ci = (process.env.CI ?? '') !== '';
const browser = process.env.E2E_BROWSER ?? '';

export default defineConfig({
    testDir: '.',
    outputDir: '../test-results',
    projects: [
        {name: 'suite', testIgnore: 'replaced.spec.ts'},
        {name: 'replaced', testMatch: 'replaced.spec.ts'}
    ],
    globalSetup: './setup.ts',
    fullyParallel: true,
    forbidOnly: ci,
    retries: ci ? 1 : 0,
    timeout: 30_000,
    globalTimeout: 4 * 60_000,
    expect: {timeout: 10_000},
    reporter: 'list',
    use: {
        ...(browser === '' ? {} : {launchOptions: {executablePath: browser}}),
        viewport: {width: 390, height: 844},
        trace: ci ? 'on-first-retry' : 'retain-on-failure'
    }
});
