import { defineConfig, devices } from '@playwright/test';

/**
 * Read environment variables from file.
 * https://github.com/motdotla/dotenv
 */
import dotenv from 'dotenv';
import path from 'path';
import { resolveLoanGroup } from './utils/loan/loanGroup';
dotenv.config({ path: path.resolve(__dirname, '.env'), quiet: true });

// Stop before any test when LOAN_GROUP is mistyped or has no URL in .env.
resolveLoanGroup();

/**
 * See https://playwright.dev/docs/test-configuration.
 */
export default defineConfig({
  testDir: './tests',
  /* The full application flow types ~40+ fields via pressSequentially against a live SIT
   * server, which comfortably exceeds Playwright's 30s default and was causing the test
   * to be torn down mid-flow (surfacing as confusing "stuck"/disabled-button failures
   * partway through, rather than an obvious timeout). */
  timeout: 120_000,
  /* Run tests in files in parallel */
  fullyParallel: true,
  /* Fail the build on CI if you accidentally left test.only in the source code. */
  forbidOnly: !!process.env.CI,
  /* Retry on CI only */
  retries: process.env.CI ? 2 : 0,
  /* Opt out of parallel tests on CI. (SIT's OTP is mocked, so every worker may share one test phone.) */
  workers: process.env.CI ? 1 : 3,
  /* Reporter to use. See https://playwright.dev/docs/test-reporters */
  // Terminal: one line per test (platform, loan group, test case). Details: the HTML report (npm run report).
  reporter: [['./reporters/conciseReporter.js'], ['html', { open: 'never' }]],
  /* Shared settings for all the projects below. See https://playwright.dev/docs/api/class-testoptions. */
  use: {
    /* Video of failed tests only: recording every test slows the browsers down when 3 run at once,
     * which makes SIT steps miss their timing. VIDEO=on records every test (e.g. as UAT evidence). */
    video: process.env.VIDEO === 'on' ? 'on' : 'retain-on-failure',
    /* Headed Chrome shows a real camera permission prompt on getUserMedia() and waits for a
     * human, which stalls the document-capture step (headless auto-denies). The flow expects
     * the camera to be denied, so deny prompts outright. */
    launchOptions: { args: ['--deny-permission-prompts'] },
    /* Keep the trace (pages, requests, answers) of every failed test, to see why without guessing. */
    trace: 'retain-on-failure',
    /* A click or fill that cannot find its target fails after this, with the locator named, instead
     * of hanging until the whole test times out (a popup that closed by itself held cases for 12 min).
     * Steps that really wait longer pass their own timeout. */
    actionTimeout: 30_000,
    navigationTimeout: 60_000,
  },

  /* Configure projects for major browsers */
  projects: [
    {
      name: 'Mobile Chrome',
      use: { ...devices['Pixel 5'] },
    },
    // {
    //   name: 'Google Chrome',
    //   use: { ...devices['Desktop Chrome'], channel: 'chrome' },
    // },
  ],
});
