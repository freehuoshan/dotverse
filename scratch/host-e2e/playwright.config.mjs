import { defineConfig } from '@playwright/test';

const devicePort = process.env.DOTVERSE_DEVICE_CDP_PORT;
if (devicePort && !/^\d{1,5}$/.test(devicePort)) throw new Error('Invalid DOTVERSE_DEVICE_CDP_PORT');
const suffix = devicePort ? `-${devicePort}` : '';

export default defineConfig({
  testDir: './e2e',
  outputDir: `../../reports/host-e2e${suffix}`,
  reporter: [['list'], ['json', { outputFile: `../../reports/host-e2e-results${suffix}.json` }]],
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
