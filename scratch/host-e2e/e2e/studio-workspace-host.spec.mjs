import { expect } from '@playwright/test';
import { test as base, createDeviceTestHostFixture as createTestHostFixture } from '../device-test.mjs';

const test = base.extend(createTestHostFixture({
  productId: 'dotversehub30.dot',
  productUrl: 'http://127.0.0.1:5178/scratch/host-e2e/conflict-fixture.html?switch-space',
}));

const openStudio = (product) => product.getByRole('tab', { name: /^创作/ }).click();
const openSpace = (product) => product.getByRole('tab', { name: /^我的空间/ }).click();

test('quick write resumes the autosaved draft; explicit new blank clears it', async ({ testHost }) => {
  const product = testHost.productFrame();
  await expect(product.getByTestId('sync-manifest-chain-btn')).toBeVisible();
  await openStudio(product);
  const title = product.getByRole('textbox', { name: '文章标题' });
  const body = product.getByRole('textbox', { name: '文章正文' });
  // A new draft can intentionally have the same title as an existing publication.
  await title.fill('Pending workspace post');
  await body.fill('Unsynced draft in local storage');
  const savedDraft = product.getByText(/草稿已保存/);
  await savedDraft.scrollIntoViewIfNeeded();
  await expect(savedDraft).toBeInViewport();
  await openSpace(product);
  await product.getByRole('button', { name: /开始写作/ }).click();
  await expect(title).toHaveValue('Pending workspace post');
  await expect(body).toHaveValue('Unsynced draft in local storage');
  await product.getByTestId('toolbar-new-blank-btn').click();
  const blank = product.getByText('已切换为新建空白文章');
  await blank.scrollIntoViewIfNeeded();
  await expect(blank).toBeInViewport();
  await expect(body).toBeEmpty();
  await openSpace(product);
  await openStudio(product);
  await expect(title).toBeEmpty();
});

test.describe('mobile viewport', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('authoring: empty post guard, three content formats, import, sync, and file backup', async ({ testHost }, info) => {
    test.setTimeout(60_000);
    const product = testHost.productFrame();
    const sync = product.getByTestId('sync-manifest-chain-btn');
    await expect(sync).toBeVisible();
    await openStudio(product);
    const title = product.getByRole('textbox', { name: '文章标题' });
    const body = product.getByRole('textbox', { name: '文章正文' });
    await title.fill('Mobile local essay');
    await body.fill('## Mobile Markdown preview');
    await product.getByRole('button', { name: '预览排版' }).click();
    const heading = product.getByRole('heading', { name: 'Mobile Markdown preview' });
    await heading.scrollIntoViewIfNeeded();
    await expect(heading).toBeInViewport();
    await product.getByRole('button', { name: /返回编辑/ }).click();
    await product.getByRole('button', { name: '保存长文' }).click();
    await expect(product.getByText(/长文已保存/)).toBeVisible();

    await product.getByRole('button', { name: /发短帖/ }).click();
    const post = product.getByRole('button', { name: '发布短帖' });
    await post.click();
    await expect(product.getByText('写几句话或添加图片/短视频后再发布')).toBeInViewport();
    await product.getByRole('textbox', { name: '短帖内容' }).fill('Mobile short post');
    await post.click();
    await expect(product.getByText(/短帖已保存/)).toBeVisible();

    await product.getByRole('button', { name: /发视频/ }).click();
    await product.getByRole('textbox', { name: '视频标题' }).fill('Mobile video link');
    const videoLink = product.getByRole('textbox', { name: '视频链接' });
    await videoLink.fill('https://www.youtube.com/shorts/abcdefghijk');
    await videoLink.blur();
    const publishVideo = product.getByRole('button', { name: '发布视频' });
    await publishVideo.scrollIntoViewIfNeeded();
    await publishVideo.click();
    try {
      await expect(product.getByText(/视频已保存/)).toBeVisible();
    } catch (error) {
      await info.attach('video-form-state', {
        body: await product.locator('body').innerText({ timeout: 1500 }).catch(() => 'Product frame unavailable'),
        contentType: 'text/plain',
      });
      throw error;
    }

    await product.getByLabel('批量导入Markdown文件').setInputFiles({
      name: 'reading.md', mimeType: 'text/markdown', buffer: Buffer.from('# Imported reading\n\nLocal note'),
    });
    await expect(product.getByText(/已批量导入 1 篇/)).toBeVisible();
    await sync.click();
    await expect(product.locator('.pending-sync-ok')).toBeInViewport();
    await expect(sync).toBeHidden();
    await product.getByRole('button', { name: '导出本地全量备份' }).click();
    const backup = product.locator('.backup-preview pre');
    await expect(backup).toContainText('Mobile local essay');
    await expect(backup).toContainText('Mobile video link');
    await openSpace(product);
    await expect(product.locator('.published-row')).toHaveCount(5);
    expect(await testHost.getNavigationLog()).toEqual([]);
  });
});

test('circles create, send, reject an oversized UTF-8 message, and broadcast reading presence', async ({ testHost }) => {
  const product = testHost.productFrame();
  await expect(product.getByTestId('sync-manifest-chain-btn')).toBeVisible();
  await product.getByRole('tab', { name: /^社群/ }).click();
  await product.getByRole('button', { name: /新建社群/ }).click();
  await product.getByPlaceholder('社群名称').fill('Local QA circle');
  await product.getByPlaceholder('主题标签').fill('reading');
  await product.getByRole('button', { name: '创建社群' }).click();
  await expect(product.getByRole('heading', { name: 'Local QA circle' })).toBeInViewport();
  const chat = product.getByPlaceholder('发一条圈内消息...');
  const send = product.getByRole('button', { name: '发送', exact: true });
  await expect(send).toBeDisabled();
  await chat.fill('书'.repeat(200));
  await expect(send).toBeDisabled();
  await expect(product.locator('.byte-count.warn')).toBeVisible();
  await chat.fill('你好，local circle');
  await send.click();
  await expect(product.locator('.chat-text').getByText('你好，local circle')).toBeVisible();
  await expect(chat).toBeEmpty();
  await product.getByPlaceholder('输入正在读的书...').fill('Local QA book');
  await product.getByRole('button', { name: '更新状态' }).click();
  await expect(product.getByText('在读状态已更新：《Local QA book》')).toBeInViewport();
});

const retryTest = base.extend(createTestHostFixture({
  productId: 'dotversehub30.dot',
  productUrl: 'http://127.0.0.1:5178/scratch/host-e2e/conflict-fixture.html?switch-space&offline-circles',
}));

retryTest('circle directory shows connection failure and recovers on retry', async ({ testHost }) => {
  const product = testHost.productFrame();
  await expect(product.getByTestId('sync-manifest-chain-btn')).toBeVisible();
  await product.getByRole('tab', { name: /^社群/ }).click();
  await expect(product.getByRole('status').filter({ hasText: '正在加载社群' })).toBeInViewport();
  const alert = product.getByRole('alert').filter({ hasText: '无法加载社群列表' });
  await expect(alert).toBeInViewport();
  await product.getByRole('button', { name: '重试加载社群' }).click();
  await expect(alert).toBeHidden();
  await expect(product.locator('.circle-item').first()).toBeInViewport();
});

retryTest('returning to the foreground reloads a failed circle directory without a click', async ({ testHost }) => {
  const product = testHost.productFrame();
  await expect(product.getByTestId('sync-manifest-chain-btn')).toBeVisible();
  await product.getByRole('tab', { name: /^社群/ }).click();
  const alert = product.getByRole('alert').filter({ hasText: '无法加载社群列表' });
  await expect(alert).toBeInViewport();
  await alert.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
    document.dispatchEvent(new Event('visibilitychange'));
    Reflect.deleteProperty(document, 'visibilityState');
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect(alert).toBeHidden();
  await expect(product.locator('.circle-item').first()).toBeInViewport();
});
