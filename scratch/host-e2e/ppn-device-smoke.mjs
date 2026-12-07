import assert from 'node:assert/strict';
import { chromium, expect } from '@playwright/test';

const [cid, asset, ...devices] = process.argv.slice(2);
assert.match(cid ?? '', /^bafy[a-z2-7]+$/);
assert.match(asset ?? '', /^index-[\w-]+\.js$/);
assert(devices.length, 'Pass linux:8080, macos:18080:19224 or android:18080:19223');

async function check(device) {
  const [name, gateway, cdp] = device.split(':');
  assert.match(name, /^[a-z]+$/);
  assert.match(gateway ?? '', /^\d+$/);
  if (cdp) assert.match(cdp, /^\d+$/);
  const url = `http://${cid}.ipfs.localhost:${gateway}/`;
  const browser = cdp ? await chromium.connectOverCDP(`http://127.0.0.1:${cdp}`) :
    await chromium.launch({ executablePath: process.env.DOTVERSE_CHROMIUM_PATH ?? '/usr/bin/google-chrome' });
  let page;
  try {
    page = cdp ? await browser.contexts()[0].newPage() : await browser.newPage();
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    // Contain the browser smoke to the local artifact; production/native routes are separate tests.
    await page.route('**/*', (route) => new URL(route.request().url()).origin === new URL(url).origin
      ? route.continue() : route.abort());
    const entry = page.waitForResponse((response) => response.url() === `${url}assets/${asset}`);
    const html = await page.goto(`${url}?lang=zh-CN`, { waitUntil: 'domcontentloaded' });
    assert.equal(html.status(), 200);
    assert.equal((await entry).status(), 200);
    const tabs = page.getByRole('tab');
    await expect(tabs).toHaveCount(4);
    for (const tab of await tabs.all()) {
      await tab.click();
      await expect(tab).toHaveAttribute('aria-selected', 'true');
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      assert(overflow <= 2, `Horizontal overflow: ${overflow}px`);
    }
    const locale = page.getByTestId('locale-select').filter({ visible: true });
    const localeBefore = await locale.inputValue();
    await locale.selectOption('en');
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await locale.selectOption(localeBefore);
    await expect(page.locator('html')).toHaveAttribute('lang', localeBefore);
    const theme = page.getByTestId('theme-toggle-btn').filter({ visible: true });
    const initial = await page.locator('html').getAttribute('data-theme');
    await theme.click();
    await expect(page.locator('html')).not.toHaveAttribute('data-theme', initial);
    await theme.click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', initial);
    assert.deepEqual(errors, []);
    return { device: name, engine: browser.version(), cid, asset, tabs: 4, localeRoundTrip: true, themeRoundTrip: true };
  } finally {
    await page?.close();
    await browser.close();
  }
}

for (const result of await Promise.allSettled(devices.map(check))) {
  if (result.status === 'fulfilled') console.log(JSON.stringify(result.value));
  else { console.error(result.reason); process.exitCode = 1; }
}
