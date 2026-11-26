import { expect, test as base } from '@playwright/test';
import { createTestHostFixture } from '@parity/truapi-host/testing/playwright';

const test = base.extend(createTestHostFixture({
  productId: 'dotversehub30.dot',
  productUrl: 'http://127.0.0.1:5178/scratch/host-e2e/conflict-fixture.html?discover=1',
}));

test('Discover asks once after a click and loads the authorized card', async ({ testHost }) => {
  await testHost.setPermissionBehavior('allow-all');
  const product = testHost.productFrame();
  const authorize = product.getByTestId('discover-authorize-origin-btn');
  await expect(authorize).toBeInViewport();
  expect(await testHost.getPermissionLog()).toEqual([]);

  await authorize.click();
  await expect(product.getByText('Custom domain loaded', { exact: true })).toBeInViewport();
  await expect(authorize).toBeHidden();
  expect(await testHost.getPermissionLog()).toMatchObject([{ tag: 'Remote', approved: true }]);
});

test('Discover keeps the card available for retry after authorization is refused', async ({ testHost }) => {
  await testHost.setPermissionBehavior('reject-all');
  const product = testHost.productFrame();
  const authorize = product.getByTestId('discover-authorize-origin-btn');
  await expect(authorize).toBeInViewport();
  expect(await testHost.getPermissionLog()).toEqual([]);

  await authorize.click();
  await expect(product.getByText(/您已拒绝访问外部域名/)).toBeInViewport();
  await expect(authorize).toBeInViewport();
  expect(await testHost.getPermissionLog()).toMatchObject([{ tag: 'Remote', approved: false }]);
});
