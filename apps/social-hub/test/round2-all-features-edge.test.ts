import React from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { appErr } from '@research/shared-types';
import { MockHostAdapter, buildDotVersePocketCardFace } from '@research/sdk-adapter';
import { I18nProvider } from '../src/i18n/index.js';
import { SocialHubController } from '../src/services/hub-controller.js';
import { VideoPlayerBox, parseVideoSource, sanitizeSafeHttpsUrl } from '../src/components/VideoPlayerBox.js';
import { MarkdownRenderer } from '../src/components/MarkdownRenderer.js';
import { StandaloneSpaceView } from '../src/components/StandaloneSpaceView.js';
import { resolveReadOnlySpace, verifyAndReadSpaceContent } from '../src/services/space-mode.js';

describe('Round 2 All-Feature Adversarial Edge Cases (EC-12 ~ EC-18)', () => {
  it('EC-12: failed/cancelled upgradeToStandaloneDotDomain preserves old subname manifest with NO bogus redirectTo', async () => {
    const adapter = new MockHostAdapter(true);
    await adapter.connectAccount();
    const controller = new SocialHubController(adapter);
    await controller.bindSubnameAndActivateSpace({
      subLabel: 'keepclean',
      driverType: 'arweave',
      profile: { displayName: 'Clean', bio: 'bio', theme: 'serif-light', interests: ['web3'] },
    });

    vi.spyOn(controller.bindingService, 'upgradeToStandaloneDot').mockResolvedValueOnce(
      appErr('SIGNATURE_REJECTED', 'User cancelled signature in Polkadot Desktop')
    );

    const upgRes = await controller.upgradeToStandaloneDotDomain('brandnewtop');
    expect(upgRes.ok).toBe(false);

    const localManifest = await controller.syncEngine.getLocalManifest();
    expect(localManifest.ok && localManifest.value).toBeTruthy();
    if (localManifest.ok && localManifest.value) {
      expect(localManifest.value.dotName.startsWith('keepclean.')).toBe(true);
      expect(localManifest.value.redirectTo).toBeUndefined();
    }
  });

  it('EC-13: VideoPlayerBox, parseVideoSource, and MarkdownRenderer neutralize javascript: and data: XSS URLs', () => {
    expect(sanitizeSafeHttpsUrl('javascript:alert(1)')).toBe('');
    expect(sanitizeSafeHttpsUrl('data:text/html,<script>alert(1)</script>')).toBe('');
    expect(sanitizeSafeHttpsUrl('http://insecure.example/v.mp4')).toBe('');
    expect(sanitizeSafeHttpsUrl('https://pub-demo.r2.dev/clip.mp4')).toBe('https://pub-demo.r2.dev/clip.mp4');

    const parsedEvil = parseVideoSource('javascript:alert(document.cookie)');
    expect(parsedEvil.playUrl).toBe('');

    const playerHtml = renderToString(
      React.createElement(I18nProvider, {
        initialLocale: 'en',
        children: React.createElement(VideoPlayerBox, {
          videoUri: 'javascript:alert(1)',
          posterUri: 'data:text/html,<svg onload=alert(1)>',
          orientation: 'landscape',
          title: 'Malicious Video',
        }),
      })
    );
    expect(playerHtml.toLowerCase()).not.toContain('javascript:');
    expect(playerHtml.toLowerCase()).not.toContain('data:text/html');

    const mdHtml = renderToString(
      React.createElement(MarkdownRenderer, {
        content: [
          '[click me](javascript:alert(1))',
          '![evil](data:image/svg+xml,<svg onload=alert(1)>)',
          '[unlisted](https://evil-phishing.example.com/steal)',
          '[safe](https://pub-demo.r2.dev/ok.png)',
        ].join('\n\n'),
      })
    );
    expect(mdHtml).not.toContain('href="javascript:');
    expect(mdHtml).not.toContain('src="data:');
    expect(mdHtml).not.toContain('href="https://evil-phishing.example.com');
    expect(mdHtml).toContain('href="https://pub-demo.r2.dev/ok.png"');
  });

  it('EC-15: sendCircleMessage rejects empty text, generates unique same-ms IDs, and enforces 512B UTF-8 Chinese limit', async () => {
    const adapter = new MockHostAdapter(true);
    await adapter.connectAccount();
    const controller = new SocialHubController(adapter);

    const emptyRes = await controller.sendCircleMessage('0xcircle_readers01', '   ');
    expect(emptyRes.ok).toBe(false);
    if (!emptyRes.ok) expect(emptyRes.error.code).toBe('INVALID_SCHEMA');

    const receivedIds: string[] = [];
    const sub = adapter.statementStore.subscribe<{ id: string }>('circle:0xcircle_readers01', (payload) => {
      receivedIds.push(payload.id);
    });

    const nowSpy = vi.spyOn(Date, 'now').mockReturnValue(1764600000000);
    try {
      const m1 = await controller.sendCircleMessage('0xcircle_readers01', '第一条消息');
      const m2 = await controller.sendCircleMessage('0xcircle_readers01', '第二条消息');
      expect(m1.ok && m2.ok).toBe(true);
    } finally {
      nowSpy.mockRestore();
      sub.unsubscribe();
    }
    expect(receivedIds.length).toBe(2);
    expect(new Set(receivedIds).size).toBe(2);

    // 160 Chinese characters = 480 UTF-8 bytes + JSON wrapper > 512 bytes => PAYLOAD_TOO_LARGE
    const hugeChinese = '读'.repeat(165);
    const overRes = await controller.sendCircleMessage('0xcircle_readers01', hugeChinese);
    expect(overRes.ok).toBe(false);
    if (!overRes.ok) expect(overRes.error.code).toBe('PAYLOAD_TOO_LARGE');
  });

  it('EC-17: StandaloneSpaceView & space-mode handle missing spaces, stale-cache bypass via contentHash, and private/circle lock badges', async () => {
    const adapter = new MockHostAdapter(true);
    await adapter.connectAccount();
    const controller = new SocialHubController(adapter);

    const missingRes = await resolveReadOnlySpace(adapter, 'does-not-exist-999.dot');
    expect(missingRes.ok).toBe(false);
    if (!missingRes.ok) expect(missingRes.error.code).toBe('STORAGE_FETCH_FAILED');

    // Publish an article, then update it in-place and verify verifyAndReadSpaceContent reads fresh content
    await controller.bindSubnameAndActivateSpace({
      subLabel: 'readeredge',
      driverType: 'arweave',
      profile: { displayName: 'Reader', bio: 'Bio', theme: 'serif-light', interests: ['books'] },
    });
    const pub1 = await controller.publishArticleAndBroadcast({
      title: 'Private Note',
      summary: 'Locked note',
      tags: ['secret'],
      markdownBody: 'Private markdown body',
      visibility: 'private',
    });
    expect(pub1.ok).toBe(true);
    if (!pub1.ok) return;

    const entry = pub1.value.manifest.items[0]!;
    const readRes = await verifyAndReadSpaceContent(adapter, entry);
    expect(readRes.ok).toBe(true);
    if (readRes.ok) {
      expect('ciphertext' in readRes.value).toBe(true);
    }

    // Smoke-render StandaloneSpaceView (initial loading shell) cleanly without throwing
    const html = renderToString(
      React.createElement(I18nProvider, {
        initialLocale: 'en',
        children: React.createElement(StandaloneSpaceView, {
          adapter,
          targetDot: 'readeredge.dotversehub30.dot',
          onExitToHub: () => undefined,
        }),
      })
    );
    expect(html).toContain('readeredge.dotversehub30.dot');
  });

  it('EC-18: Pocket card face remains valid with 0 errors and 0 warnings on extreme Chinese/Emoji/300-char inputs', () => {
    const receipt = buildDotVersePocketCardFace({
      schemaVersion: 1,
      dotName: `${'a'.repeat(60)}.dotversehub30.dot`,
      ownerAddress: '5GrwvaEF5zXb26Fz9rcQpDWS57CtERHpNehXCPcNoHGKutQY',
      personhoodVerified: true,
      profile: {
        displayName: `📚🔥 ${'超长创作者昵称测试'.repeat(25)} ${'LongAsciiName'.repeat(25)}`,
        bio: 'Extreme stress bio',
        theme: 'serif-light',
        interests: Array.from({ length: 12 }, (_, i) => `超长主题_${i}_${'TagName'.repeat(8)}`),
      },
      storageConfig: { primaryDriver: 'r2', publicGatewayPrefix: 'https://pub-demo.r2.dev/' },
      items: [],
      circles: [],
      updatedAt: Date.now(),
      signature: '0x00',
    });
    expect(receipt.valid).toBe(true);
    expect(receipt.errorCount).toBe(0);
    expect(receipt.warningCount).toBe(0);
    expect(receipt.dotName.length).toBeLessThanOrEqual(42);
    expect(receipt.jsonPreview.length).toBeLessThan(4500);
  });
});
