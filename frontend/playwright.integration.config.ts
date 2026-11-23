import { defineConfig } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
if (!process.env.QARYATI_E2E_STATE || !process.env.QARYATI_E2E_REPORT)
  throw new Error('Use the opt-in isolated integration runner.');
const state = JSON.parse(
  fs.readFileSync(process.env.QARYATI_E2E_STATE, 'utf8'),
);
export default defineConfig({
  testDir: './integration',
  testMatch: process.env.QARYATI_E2E_RESTART
    ? 'restart.test.ts'
    : 'workflows.test.ts',
  workers: 1,
  fullyParallel: false,
  retries: 0,
  timeout: 45000,
  reporter: [
    ['list'],
    [
      'json',
      {
        outputFile: path.join(
          process.env.QARYATI_E2E_REPORT,
          process.env.QARYATI_E2E_RESTART ? 'restart.json' : 'playwright.json',
        ),
      },
    ],
  ],
  outputDir: path.join(
    process.env.QARYATI_E2E_REPORT,
    process.env.QARYATI_E2E_RESTART ? 'restart-artifacts' : 'artifacts',
  ),
  use: {
    baseURL: state.baseURL,
    headless: true,
    locale: 'en-US',
    trace: 'off',
    screenshot: 'off',
    launchOptions: {
      executablePath: state.chrome,
      args: [
        '--ignore-certificate-errors-spki-list=' + state.spki,
        '--host-resolver-rules=MAP qaryati.test 127.0.0.1',
        '--no-proxy-server',
      ],
    },
  },
});
