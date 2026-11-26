import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  outputDir: '../../reports/host-e2e',
  reporter: [['list'], ['json', { outputFile: '../../reports/host-e2e-results.json' }]],
  use: {
    viewport: { width: 1100, height: 900 },
    launchOptions: { executablePath: process.env.DOTVERSE_CHROMIUM_PATH },
  },
  webServer: {
    command: 'node ./node_modules/vite/bin/vite.js --config apps/social-hub/vite.config.ts --host 127.0.0.1 --port 5178 --strictPort',
    cwd: '../..',
    url: 'http://127.0.0.1:5178/scratch/host-e2e/conflict-fixture.html',
  },
});
