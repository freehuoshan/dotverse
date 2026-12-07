import { expect } from '@playwright/test';
import { test as base, createDeviceTestHostFixture as createTestHostFixture } from '../device-test.mjs';

const test = base.extend(createTestHostFixture({
  productId: 'dotversehub30.dot',
  productUrl: 'http://127.0.0.1:5178/scratch/host-e2e/conflict-fixture.html?switch-space',
}));

test('both workspace switchers keep pending edits until the user syncs', async ({ testHost }) => {
  const product = testHost.productFrame();
  const sync = product.getByTestId('sync-manifest-chain-btn');
  const warning = product.getByRole('alert').filter({ hasText: '当前空间还有未同步的修改' });
  const account = product.locator('.account-chip');
  const navSwitcher = product.getByTestId('nav-owned-space-switcher');
  const heroSwitcher = product.getByTestId('owned-space-switcher');
  const current = 'activeroom.yourapp.dot';
  const target = 'otherroom.yourapp.dot';

  await expect(sync).toBeInViewport();
  await account.click();
  await navSwitcher.selectOption(target);
  await expect(warning).toBeInViewport();
  await expect(account).toContainText(current);

  await product.getByRole('tab', { name: /^我的空间/ }).click();
  const post = product.getByText('Pending workspace post', { exact: true }).first();
  await expect(post).toBeInViewport();
  await heroSwitcher.selectOption(target);
  await expect(heroSwitcher).toHaveValue(current);
  await expect(warning).toBeInViewport();
  await expect(product.getByText(`已切换至空间 ${target}`)).toBeHidden();
  await expect(post).toBeInViewport();

  await sync.click();
  await expect(warning).toBeHidden();
  await expect(sync).toBeHidden();
  await heroSwitcher.selectOption(target);
  await expect(account).toContainText(target);
  await expect(product.getByText(`已切换至空间 ${target}`)).toBeInViewport();
  await expect(post).toBeHidden();
  expect(await testHost.getNavigationLog()).toEqual([]);
});
