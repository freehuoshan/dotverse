import assert from 'node:assert/strict';
import { chromium, test as base } from '@playwright/test';
import { createTestHostFixture } from '@parity/truapi-host/testing/playwright';

const cdpPort = process.env.DOTVERSE_DEVICE_CDP_PORT;
if (cdpPort) assert.match(cdpPort, /^\d{1,5}$/);

export const test = cdpPort ? base.extend({
  page: async ({ viewport }, use) => {
    const browser = await chromium.connectOverCDP(`http://127.0.0.1:${cdpPort}`);
    const page = await browser.contexts()[0].newPage();
    try {
      if (viewport) await page.setViewportSize(viewport);
      await use(page);
    } finally {
      await page.close();
      await browser.close();
    }
  },
}) : base;

export function createDeviceTestHostFixture(options) {
  return createTestHostFixture({
    ...options,
    ...(cdpPort ? { hostUrl: 'http://127.0.0.1:15179' } : {}),
  });
}
