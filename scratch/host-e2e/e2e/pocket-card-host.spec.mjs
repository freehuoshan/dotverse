import { expect } from '@playwright/test';
import { test as base, createDeviceTestHostFixture } from '../device-test.mjs';

const test = base.extend(createDeviceTestHostFixture({
  productId: 'dotversehub30.dot',
  productUrl: 'http://127.0.0.1:5178/scratch/host-e2e/conflict-fixture.html?pocket',
}));

test('previewing a knowledge card does not open Pocket until the user chooses to add it', async ({ testHost }) => {
  const product = testHost.productFrame();
  await product.getByRole('button', { name: /generate.*pocket/i }).click();
  const add = product.getByRole('button', { name: 'Add to Pocket' });
  await expect(add).toBeInViewport();
  await expect(product.locator('.pocket-card-preview')).toContainText('conflict-acceptance.yourapp.dot');
  expect(await testHost.getNavigationLog()).toEqual([]);
  await add.click();
  await expect.poll(() => testHost.getNavigationLog()).toEqual([
    'polkadotapp://pocket/add?product=dotversehub30.dot&card=dotverse-space-card',
  ]);
});
