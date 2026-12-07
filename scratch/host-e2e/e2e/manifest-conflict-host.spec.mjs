import { expect } from '@playwright/test';
import { test as base, createDeviceTestHostFixture as createTestHostFixture } from '../device-test.mjs';

const test = base.extend(createTestHostFixture({
  productId: 'dotversehub30.dot',
  productUrl: 'http://127.0.0.1:5178/scratch/host-e2e/conflict-fixture.html',
}));

test.beforeEach(async ({ testHost }) => {
  await expect(testHost.productFrame().getByTestId('sync-manifest-chain-btn')).toBeVisible();
});

test('cancel preserves pending work and merge syncs both devices', async ({ testHost }) => {
  const product = testHost.productFrame();
  const sync = product.getByTestId('sync-manifest-chain-btn');
  const modal = product.getByTestId('manifest-conflict-modal');
  const content = product.getByRole('list', { name: '已保存内容' });

  await sync.click();
  await expect(modal).toBeInViewport();
  await expect(modal.getByText('Device B post')).toBeInViewport();
  await modal.getByRole('button', { name: '稍后处理' }).click();
  await expect(modal).toBeHidden();
  await expect(sync).toBeInViewport();

  await sync.click();
  await modal.getByTestId('conflict-merge-btn').click();
  await expect(modal).toBeHidden();
  await expect(content.getByRole('listitem')).toHaveCount(2);
  await expect(content.getByText('Device B post')).toBeInViewport();
  await sync.click();
  await expect(sync).toBeHidden();
  await expect(product.locator('.pending-sync-ok')).toBeInViewport();
});

test('force keeps local content and records cross-space navigation through the Host', async ({ testHost }) => {
  const product = testHost.productFrame();
  const sync = product.getByTestId('sync-manifest-chain-btn');
  const modal = product.getByTestId('manifest-conflict-modal');
  const content = product.getByRole('list', { name: '已保存内容' });

  await sync.click();
  await expect(modal).toBeInViewport();
  await modal.getByTestId('conflict-force-btn').click();
  await expect(modal).toBeHidden();
  await expect(content.getByRole('listitem')).toHaveCount(1);
  await expect(content.getByText('Device A post')).toBeInViewport();
  await sync.click();
  await expect(sync).toBeHidden();
  await expect(product.locator('.pending-sync-ok')).toBeInViewport();

  await product.getByRole('button', { name: '打开独立书房' }).click();
  await expect.poll(() => testHost.getNavigationLog()).toEqual([
    'polkadot://app.conflict-acceptance.dotversehub30.dot',
  ]);
});
